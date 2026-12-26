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
export interface OrgPerson { externalUserId: string; email: string; name: string }
export interface OrgBody { name: string; owner: OrgPerson; issueModuleKey?: boolean; status: 'active' | 'suspended' }
export interface OrgAnswer {
  externalOrgId: string; tenantId: string; slug?: string; name: string; status: string; created?: boolean; ownerUserId?: string;
  moduleKey: { connectApiKey: string; signingSecret: string } | null;
}
export interface PersonBody {
  externalUserId: string; email: string; name: string; title?: string; phone?: string;
  role: 'admin' | 'member' | 'guest'; status: 'active' | 'deactivated' | 'removed'; dmWith?: string[];
}
export interface PersonResult { externalUserId: string; userId?: string | null; outcome: 'created' | 'linked' | 'updated' | 'unchanged' | 'deactivated' | 'failed'; error?: string | null }
export interface PlanBody { planName: string; endsAt: string | null; graceEndsAt?: string | null }
export interface LaunchBody {
  user: { externalUserId: string }; view: 'embed' | 'tab'; mode?: 'communication';
  conversationId?: string; withUser?: { externalUserId: string }; deviceName?: string;
}
export interface LaunchAnswer { code: string; expiresAt: string; userId: string; url: string }

const join = (base: string, path: string) => `${base.replace(/\/+$/, '')}${path}`;

export class SampConnectClient {
  constructor(private readonly baseUrl: string) {}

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
      if (!err?.message) throw new SampConnectError('SampConnect refused the key. Check it in Settings → Integrations → SampConnect chat.', res.status, err?.code ?? null, err?.details ?? {});
    }
    throw new SampConnectError(err?.message?.slice(0, 300) || `SampConnect answered ${res.status}.`, res.status, err?.code ?? null, err?.details ?? {});
  }

  // ── Partner API ──
  me(partnerKey: string) {
    return this.call<PartnerMe>(partnerKey, 'GET', '/v1/partner/me');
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

  // ── Module API ──
  launch(moduleKey: string, body: LaunchBody) {
    return this.call<LaunchAnswer>(moduleKey, 'POST', '/v1/integration/launch', body);
  }
}

/** Settings → Integrations → SampConnect chat → Test: asks SampConnect who the key belongs to. */
export async function testPartnerKey(env: Record<string, string | undefined>): Promise<{ ok: boolean; message: string }> {
  const url = env.SAMPCONNECT_PARTNER_URL?.trim();
  const key = env.SAMPCONNECT_PARTNER_KEY?.trim();
  if (!url || !key) return { ok: false, message: 'Enter the SampConnect address and the SampTrek partner key first.' };
  try {
    const me = await new SampConnectClient(url).me(key);
    if (me.product && me.product !== 'samptrek') return { ok: false, message: `This key belongs to the ${me.product} partner link, not SampTrek. Make a SampTrek key in SampConnect Console → Partner links.` };
    const where = me.origins?.length ? ` Allowed SampTrek addresses: ${me.origins.join(', ')}.` : ' No SampTrek address is listed in SampConnect yet, so the chat cannot open inside SampTrek pages.';
    return { ok: true, message: `Connected to SampConnect as "${me.name}" (${me.orgCount} organisation${me.orgCount === 1 ? '' : 's'}).${where}` };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
