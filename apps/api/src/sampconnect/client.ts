/**
 * The SampConnect APIs SampTrek calls (docs/SAMPCONNECT_CHAT.md):
 *  - Partner API  /v1/partner/*      with the server's partner key (pk_samptrek_…): organisations, people, plan, sign-out
 *  - Module API   /v1/integration/*  with one organisation's module key (sk_samptrek_…): one-use launch codes
 * Every call times out after 10 seconds. Errors come back as {"error":{"code","message","details"}}.
 */

export type SampConnectHttp = (url: string, init: RequestInit) => Promise<Response>;

/** Swappable in tests (the stand-in SampConnect in test/e2e/sampconnect-fixture.ts). */
export const sampconnectHttp: { fetch: SampConnectHttp } = {
  fetch: (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(10_000) }),
};

export class SampConnectError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string | null,
    readonly details: Record<string, unknown> = {},
    /** A 404 that is not SampConnect's own NOT_FOUND: this SampConnect does not have the route yet. */
    readonly missingRoute = false,
  ) {
    super(message);
  }
  get reason(): string | null {
    return typeof this.details.reason === 'string' ? this.details.reason : null;
  }
}

export interface PartnerMe { partnerId: string; product: string; name: string; origins: string[]; orgCount: number; webUrl?: string | null }
export interface OrgPerson { externalUserId: string; email: string; name: string; emailProved: boolean }
export interface OrgBody { name: string; owner: OrgPerson; issueModuleKey?: boolean; status: 'active' | 'suspended' }
export interface OrgAnswer {
  externalOrgId: string; tenantId: string; slug?: string; name: string; status: string; created?: boolean; ownerUserId?: string;
  moduleKey: { connectApiKey: string; signingSecret: string } | null;
}
export interface PersonBody {
  externalUserId: string; email: string; name: string; emailProved?: boolean; title?: string; phone?: string;
  role: 'admin' | 'member' | 'guest'; status: 'active' | 'deactivated' | 'removed'; dmWith?: string[];
}
export interface PersonResult { externalUserId: string; userId?: string | null; outcome: 'created' | 'linked' | 'updated' | 'unchanged' | 'deactivated' | 'failed'; error?: string | null }
export interface PlanBody { planName: string; endsAt: string | null; graceEndsAt?: string | null }
export interface LaunchBody {
  user: { externalUserId: string }; view: 'embed' | 'tab'; mode?: 'communication';
  conversationId?: string; withUser?: { externalUserId: string }; deviceName?: string;
}
export interface LaunchAnswer { code: string; expiresAt: string; userId: string; url: string }
/** POST /v1/partner/open/exchange (docs/SAMPCONNECT_OPEN.md): who clicked SampTrek in "My applications". */
export interface OpenAnswer { externalOrgId: string; externalUserId: string; sampconnectUserId?: string | null; email?: string | null; twoStep?: boolean }

const join = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`;

export class SampConnectClient {
  constructor(private readonly baseUrl: string) {}

  /** The live terms, offers, privacy and consent words. Public in SampConnect: no key is sent. */
  async legal(): Promise<unknown> {
    const res = await sampconnectHttp.fetch(join(this.baseUrl, '/v1/legal'), { method: 'GET', headers: { accept: 'application/json' } });
    if (!res.ok) throw new SampConnectError(`SampConnect answered ${res.status} for its terms.`, res.status, null);
    return res.json();
  }

  private async call<T>(key: string, method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await sampconnectHttp.fetch(join(this.baseUrl, path), {
        method,
        headers: { authorization: `Bearer ${key}`, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      });
    } catch (e) {
      const m = (e as Error).name === 'TimeoutError' ? 'SampConnect did not answer within 10 seconds.' : `Could not reach SampConnect (${(e as Error).message.slice(0, 160)}).`;
      throw new SampConnectError(m, 0, 'UNREACHABLE');
    }
    const text = await res.text();
    let json: unknown = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    if (res.ok) return json as T;
    const err = (json as { error?: { code?: string; message?: string; details?: Record<string, unknown> } } | null)?.error;
    if (res.status === 404 && err?.code !== 'NOT_FOUND') {
      throw new SampConnectError(`This SampConnect does not have ${method} ${path.replace(/\/[^/]*@[^/]*/g, '/…')} yet. It needs updating.`, 404, err?.code ?? null, err?.details ?? {}, true);
    }
    if (res.status === 401 || res.status === 403) {
      if (res.status === 401 || !err?.message) throw new SampConnectError(REFUSED, res.status, err?.code ?? null, err?.details ?? {});
    }
    throw new SampConnectError(err?.message?.slice(0, 300) || `SampConnect answered ${res.status}.`, res.status, err?.code ?? null, err?.details ?? {});
  }

  // ── Partner API ──
  me(partnerKey: string) {
    return this.call<PartnerMe>(partnerKey, 'GET', '/v1/partner/me');
  }
  /** Our own web addresses: only these may show SampConnect inside a frame (v2, section 5.1). */
  putOrigins(partnerKey: string, origins: string[]) {
    return this.call<{ origins: string[] }>(partnerKey, 'PUT', '/v1/partner/me/origins', { origins });
  }
  putOrg(partnerKey: string, externalOrgId: string, body: OrgBody) {
    return this.call<OrgAnswer>(partnerKey, 'PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}`, body);
  }
  putPeople(partnerKey: string, externalOrgId: string, people: PersonBody[]) {
    return this.call<{ results: PersonResult[] }>(partnerKey, 'PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/people`, { people });
  }
  putPlan(partnerKey: string, externalOrgId: string, body: PlanBody) {
    return this.call<{ stage: string; access: string; endsAt: string | null }>(partnerKey, 'PUT', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/plan`, body);
  }
  signOut(partnerKey: string, externalOrgId: string, externalUserId: string) {
    return this.call<unknown>(partnerKey, 'POST', `/v1/partner/orgs/${encodeURIComponent(externalOrgId)}/people/${encodeURIComponent(externalUserId)}/sign-out`, {});
  }

  /** One-click opening: swap the one-time code from SampConnect's form POST. Called once, never retried. */
  openExchange(partnerKey: string, code: string) {
    return this.call<OpenAnswer>(partnerKey, 'POST', '/v1/partner/open/exchange', { code });
  }
  /** Tell SampConnect where "My applications" sends people (this SampTrek's own /sampconnect/open). */
  putOpen(partnerKey: string, openUrl: string) {
    return this.call<unknown>(partnerKey, 'PUT', '/v1/partner/me/open', { openUrl });
  }

  // ── Module API ──
  launch(moduleKey: string, body: LaunchBody) {
    return this.call<LaunchAnswer>(moduleKey, 'POST', '/v1/integration/launch', body);
  }
}

export const REFUSED = 'SampConnect refused this connection code. Paste a new one from SampConnect Console > Connected apps.';
export const INCOMPLETE_CODE = 'This connection code is incomplete. Copy it again from SampConnect Console > Connected apps.';

/**
 * A connection code from SampConnect Console → Connected apps → SampTrek → Connect: `scc1_` + base64url of
 * `{"u": "<SampConnect API address>", "k": "<partner key>"}`. Returns null when it is not a whole, valid code.
 */
export function decodeConnectionCode(code: string): { url: string; key: string } | null {
  const c = code.trim();
  if (!c.startsWith('scc1_')) return null;
  try {
    const raw = c.slice(5);
    if (!/^[A-Za-z0-9_-]+={0,2}$/.test(raw)) return null;
    const j = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as { u?: unknown; k?: unknown };
    if (typeof j.u !== 'string' || typeof j.k !== 'string') return null;
    const url = j.u.trim();
    const key = j.k.trim();
    if (!/^https?:\/\/[^\s/]/i.test(url) || !key.startsWith('pk_') || key.length > 500 || url.length > 500) return null;
    new URL(url);
    return { url, key };
  } catch {
    return null;
  }
}

/** Our own web addresses in origin form (1 to 5, http(s), no path). */
export function ownOrigins(origins: string[]): string[] {
  const out: string[] = [];
  for (const o of origins) {
    try {
      const u = new URL(o);
      if ((u.protocol === 'https:' || u.protocol === 'http:') && !out.includes(u.origin)) out.push(u.origin);
    } catch {
      /* not an address */
    }
  }
  return out.slice(0, 5);
}

/**
 * The connection test (v2, section 5.1): who the key belongs to, then tell SampConnect our own web addresses so it
 * opens inside SampTrek. An older SampConnect without that route still connects and says what to add by hand.
 */
export async function testConnection(env: Record<string, string | undefined>, origins: string[]): Promise<{ ok: boolean; message: string; webUrl?: string | null }> {
  const url = env.SAMPCONNECT_PARTNER_URL?.trim();
  const key = env.SAMPCONNECT_PARTNER_KEY?.trim();
  if (!url || !key) return { ok: false, message: 'Paste the connection code from SampConnect Console > Connected apps first.' };
  const client = new SampConnectClient(url);
  let me: PartnerMe;
  try {
    me = await client.me(key);
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
  if (me.product && me.product !== 'samptrek') return { ok: false, message: `This connection code belongs to ${me.product}, not SampTrek. Copy the code from the SampTrek card in SampConnect Console > Connected apps.` };
  const mine = ownOrigins(origins);
  const where = mine.join(', ');
  if (!mine.length) return { ok: true, message: `Connected (${me.name}). SampTrek has no web address set (WEB_ORIGIN), so SampConnect cannot open inside its pages yet.`, webUrl: me.webUrl ?? null };
  try {
    await client.putOrigins(key, mine);
    return { ok: true, message: `Connected (${me.name}). SampConnect now opens inside ${where}.`, webUrl: me.webUrl ?? null };
  } catch (e) {
    const err = e as SampConnectError;
    if (err.missingRoute || err.status === 404) return { ok: true, message: `Connected (${me.name}). Add ${where} in SampConnect Console > Connected apps > SampTrek > More.`, webUrl: me.webUrl ?? null };
    return { ok: true, message: `Connected (${me.name}), but SampConnect did not take this SampTrek's address (${err.message}). Add ${where} in SampConnect Console > Connected apps > SampTrek > More.`, webUrl: me.webUrl ?? null };
  }
}
