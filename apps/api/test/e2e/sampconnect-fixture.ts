/**
 * A stand-in SampConnect for tests (docs/SAMPCONNECT_CHAT.md): answers the partner, module and launch routes
 * the way the real one does, keeps what it was sent, and can be told to fail. Plug it in with `install()`.
 */
import { sampconnectHttp, SampConnectHttp } from '../../src/sampconnect/client';

export interface FakeOrg { tenantId: string; name: string; status: string; owner: string; moduleKey: string; plan?: unknown; people: Map<string, Record<string, unknown>> }

export class FakeSampConnect {
  readonly base = 'https://connect.test/api';
  readonly web = 'https://connect-web.test';
  orgs = new Map<string, FakeOrg>();
  calls: { method: string; path: string; body: unknown; auth: string }[] = [];
  /** path regex → forced answer */
  failures: { re: RegExp; status: number; body: unknown; times?: number }[] = [];
  /** People SampConnect refuses, with its reason. */
  refuse = new Map<string, string>();
  noPlanRoute = false;
  noMode = false;
  /** An older SampConnect without PUT /v1/partner/me/origins. */
  noOrigins = false;
  origins: string[] = [];
  /** GET /v1/legal. null: a SampConnect that does not have it yet. */
  legal: unknown = null;
  /** One-click opening (docs/SAMPCONNECT_OPEN.md): one-time codes, for which app, until when, used or not. */
  openCodes = new Map<string, { answer: Record<string, unknown>; app: string; expiresAt: number; used: boolean }>();
  /** An older SampConnect without POST /v1/partner/open/exchange and PUT /v1/partner/me/open. */
  noOpen = false;
  openUrl: string | null = null;
  private original: SampConnectHttp | null = null;

  install() {
    this.original = sampconnectHttp.fetch;
    sampconnectHttp.fetch = (url, init) => this.handle(url, init);
  }
  uninstall() {
    if (this.original) sampconnectHttp.fetch = this.original;
  }
  reset() {
    this.orgs.clear();
    this.calls = [];
    this.failures = [];
    this.refuse.clear();
    this.noPlanRoute = false;
    this.noMode = false;
    this.noOrigins = false;
    this.origins = [];
    this.legal = null;
    this.openCodes.clear();
    this.noOpen = false;
    this.openUrl = null;
  }
  /** A one-time code as SampConnect's "My applications" page would post it. */
  issueOpen(answer: Record<string, unknown>, opts: { app?: string; ttlMs?: number } = {}) {
    const code = `oc_${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
    this.openCodes.set(code, { answer, app: opts.app ?? 'samptrek', expiresAt: Date.now() + (opts.ttlMs ?? 60_000), used: false });
    return code;
  }
  count(re: RegExp, method?: string) {
    return this.calls.filter((c) => re.test(c.path) && (!method || c.method === method)).length;
  }

  private json(status: number, body: unknown) {
    return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  }

  private async handle(url: string, init: RequestInit): Promise<Response> {
    const u = new URL(url);
    const path = u.pathname.replace(/^\/api/, '');
    const method = (init.method ?? 'GET').toUpperCase();
    const body = init.body ? JSON.parse(String(init.body)) : undefined;
    const auth = String((init.headers as Record<string, string>)?.authorization ?? '');
    this.calls.push({ method, path, body, auth });
    for (const f of this.failures) {
      if (f.re.test(path) && (f.times === undefined || f.times > 0)) {
        if (f.times !== undefined) f.times--;
        return this.json(f.status, f.body);
      }
    }
    const partner = auth === 'Bearer pk_samptrek_test';
    let m: RegExpExecArray | null;
    if (method === 'GET' && path === '/v1/legal') return this.legal ? this.json(200, this.legal) : this.json(404, { message: 'Cannot GET /v1/legal', statusCode: 404 });
    if (method === 'GET' && path === '/v1/partner/me') {
      if (!partner) return this.json(401, { error: { code: 'UNAUTHORIZED', message: 'Unknown partner key' } });
      return this.json(200, { partnerId: 'p1', product: 'samptrek', name: 'SampTrek', origins: ['http://localhost:3000'], orgCount: this.orgs.size, webUrl: this.web });
    }
    if (method === 'PUT' && path === '/v1/partner/me/origins') {
      if (!partner) return this.json(401, { error: { code: 'UNAUTHORIZED', message: 'Unknown partner key' } });
      if (this.noOrigins) return this.json(404, { message: `Cannot PUT ${path}`, statusCode: 404 });
      this.origins = body.origins;
      return this.json(200, { origins: this.origins });
    }
    if (method === 'PUT' && path === '/v1/partner/me/open') {
      if (!partner) return this.json(401, { error: { code: 'UNAUTHORIZED', message: 'Unknown partner key' } });
      if (this.noOpen) return this.json(404, { message: `Cannot PUT ${path}`, statusCode: 404 });
      this.openUrl = body.openUrl;
      return this.json(200, { openUrl: this.openUrl });
    }
    if (method === 'POST' && path === '/v1/partner/open/exchange') {
      if (this.noOpen) return this.json(404, { message: `Cannot POST ${path}`, statusCode: 404 });
      if (!partner) return this.json(401, { error: { code: 'UNAUTHORIZED', message: 'Unknown partner key' } });
      const c = this.openCodes.get(String(body?.code ?? ''));
      if (!c) return this.json(404, { error: { code: 'NOT_FOUND', message: 'Unknown code' } });
      if (c.used) return this.json(410, { error: { code: 'CODE_USED', message: 'This code was already used' } });
      if (c.expiresAt < Date.now()) return this.json(410, { error: { code: 'CODE_EXPIRED', message: 'This code has expired' } });
      if (c.app !== 'samptrek') return this.json(403, { error: { code: 'WRONG_APP', message: 'This code is for another app' } });
      c.used = true;
      return this.json(200, c.answer);
    }
    if ((m = /^\/v1\/partner\/orgs\/([^/]+)$/.exec(path)) && method === 'PUT') {
      if (!partner) return this.json(401, { error: { code: 'UNAUTHORIZED', message: 'Unknown partner key' } });
      const id = decodeURIComponent(m[1]!);
      const existing = this.orgs.get(id);
      const created = !existing;
      const org: FakeOrg = existing ?? { tenantId: `t_${id}`, name: body.name, status: body.status, owner: body.owner.externalUserId, moduleKey: `sk_samptrek_${id}`, people: new Map() };
      Object.assign(org, { name: body.name, status: body.status, owner: body.owner.externalUserId });
      if (body.issueModuleKey) org.moduleKey = `sk_samptrek_${id}_${this.calls.length}`;
      this.orgs.set(id, org);
      return this.json(200, { externalOrgId: id, tenantId: org.tenantId, slug: id, name: org.name, status: org.status, created, ownerUserId: 'u1', moduleKey: created || body.issueModuleKey ? { connectApiKey: org.moduleKey, signingSecret: 'sig' } : null });
    }
    if ((m = /^\/v1\/partner\/orgs\/([^/]+)\/people$/.exec(path)) && method === 'PUT') {
      const org = this.orgs.get(decodeURIComponent(m[1]!));
      if (!org) return this.json(404, { error: { code: 'NOT_FOUND', message: 'No such organisation' } });
      const results = (body.people as Record<string, unknown>[]).map((p) => {
        const id = String(p.externalUserId);
        const why = this.refuse.get(id);
        if (why) return { externalUserId: id, userId: null, outcome: 'failed', error: why };
        const before = org.people.get(id);
        org.people.set(id, p);
        const outcome = !before ? 'created' : p.status !== 'active' ? 'deactivated' : JSON.stringify(before) === JSON.stringify(p) ? 'unchanged' : 'updated';
        return { externalUserId: id, userId: `c_${id}`, outcome, error: null };
      });
      return this.json(200, { results });
    }
    if ((m = /^\/v1\/partner\/orgs\/([^/]+)\/plan$/.exec(path)) && method === 'PUT') {
      if (this.noPlanRoute) return this.json(404, { message: `Cannot PUT ${path}`, statusCode: 404 });
      const org = this.orgs.get(decodeURIComponent(m[1]!));
      if (!org) return this.json(404, { error: { code: 'NOT_FOUND', message: 'No such organisation' } });
      org.plan = body;
      return this.json(200, { stage: 'active', access: 'full', endsAt: body.endsAt });
    }
    if ((m = /^\/v1\/partner\/orgs\/([^/]+)\/people\/([^/]+)\/sign-out$/.exec(path)) && method === 'POST') {
      return this.json(200, { ok: true });
    }
    if (method === 'POST' && path === '/v1/integration/launch') {
      const org = [...this.orgs.values()].find((o) => auth === `Bearer ${o.moduleKey}`);
      if (!org) return this.json(401, { error: { code: 'UNAUTHORIZED', message: 'Unknown module key' } });
      if (this.noMode && body.mode) return this.json(400, { error: { code: 'VALIDATION', message: 'mode is not allowed' } });
      const person = org.people.get(body.user.externalUserId);
      if (!person || person.status !== 'active') return this.json(403, { error: { code: 'FORBIDDEN', message: 'This person has no active account' } });
      const extra = body.conversationId ? `&c=${body.conversationId}` : body.withUser ? `&w=${body.withUser.externalUserId}` : '';
      return this.json(200, { code: 'one-use', expiresAt: new Date(Date.now() + 60_000).toISOString(), userId: `c_${body.user.externalUserId}`, url: `${this.web}/launch#code=one-use&u=c_${body.user.externalUserId}${extra}${body.view === 'embed' ? '&embed=1' : ''}&app=samptrek` });
    }
    return this.json(404, { message: `Cannot ${method} ${path}`, statusCode: 404 });
  }
}
