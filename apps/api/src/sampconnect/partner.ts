/** Calls to SampConnect (docs/SAMPCONNECT.md): with the SampTrek partner key, or with the key of one organisation. */

export interface ConnectReply { status: number; text(): Promise<string> }
export type ConnectHttp = (url: string, init?: { method?: string; headers?: Record<string, string>; body?: string }) => Promise<ConnectReply>;

export class ConnectError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string, readonly reason?: string) { super(message); }
  /** The address answers, but has no such route. SampConnect's own "not found" carries the code NOT_FOUND. */
  get missingRoute() { return this.status === 404 && this.code !== 'NOT_FOUND'; }
}

/** Never logs or returns the key. */
export async function connectRequest<T>(http: ConnectHttp, base: string, key: string, method: 'GET' | 'PUT' | 'POST', path: string, body?: unknown): Promise<T> {
  let status: number;
  let text: string;
  try {
    const r = await http(base + path, {
      method,
      headers: { Accept: 'application/json', Authorization: `Bearer ${key}`, ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    status = r.status;
    text = await r.text();
  } catch {
    throw new ConnectError('SampConnect could not be reached.');
  }
  let data: unknown = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* judged below */ }
  if (status >= 200 && status < 300) {
    if (data === null && status !== 204) throw new ConnectError('The address answered, but not as SampConnect.', status);
    return data as T;
  }
  const e = (data as { error?: { code?: unknown; message?: unknown; details?: { reason?: unknown } } } | null)?.error;
  const code = typeof e?.code === 'string' ? e.code : undefined;
  const reason = typeof e?.details?.reason === 'string' ? e.details.reason : undefined;
  if (status === 404 && code !== 'NOT_FOUND') throw new ConnectError('This SampConnect does not have that function yet. It needs an update.', 404, code);
  if (status === 401) throw new ConnectError('SampConnect did not accept the key. It may have been turned off or replaced there.', 401, code, reason);
  throw new ConnectError(typeof e?.message === 'string' ? e.message.slice(0, 300) : `SampConnect answered with an error (HTTP ${status}).`, status, code, reason);
}

export interface PartnerMe { product: string; origins: string[]; webUrl: string | null }
export interface PartnerOrg { tenantId: string; moduleKey: { connectApiKey: string } | null }
export interface PartnerPerson { externalUserId: string; email: string; name: string; title: string | null; role: 'admin' | 'member'; status: 'active' | 'deactivated' | 'removed' }
export interface PartnerPersonResult { externalUserId: string; userId: string | null; outcome: string; error: string | null }

export const originOf = (url: string | null | undefined) => (url && URL.canParse(url) ? new URL(url).origin : null);

/** Finds the API at the address, or under /api where the web app and the API share one address. */
export async function findConnect(http: ConnectHttp, address: string, key: string): Promise<{ base: string; me: PartnerMe }> {
  const base = address.replace(/\/+$/, '');
  const ask = async (b: string) => ({ base: b, me: await connectRequest<PartnerMe>(http, b, key, 'GET', '/v1/partner/me') });
  const found = await ask(base).catch(async (e) => {
    if (!(e instanceof ConnectError && (e.missingRoute || (e.status ?? 500) < 300)) || base.endsWith('/api')) throw e;
    return ask(`${base}/api`).catch((again) => { throw again instanceof ConnectError && again.status === 401 ? again : e; });
  });
  if (found.me?.product !== 'samptrek') {
    throw new ConnectError(typeof found.me?.product === 'string' ? 'This key belongs to another Sampledge app. Make one under Partner links → SampTrek link in the SampConnect Console.' : 'The address answered, but not as SampConnect.');
  }
  return found;
}

/** The Test button in Settings → Integrations. */
export async function testConnect(http: ConnectHttp, address: string, key: string, web: string | undefined): Promise<{ ok: boolean; message: string }> {
  try {
    const { me } = await findConnect(http, address, key);
    const ours = originOf(web);
    const listed = Array.isArray(me.origins) && me.origins.some((o) => originOf(o) === ours);
    if (ours && !listed) return { ok: false, message: `The key works, but SampConnect does not list ${ours} yet, so it cannot open inside SampTrek. Add it in the SampConnect Console under Partner links → SampTrek addresses.` };
    return { ok: true, message: 'Connected. SampConnect opens from the button at the bottom right of every page.' };
  } catch (e) {
    return { ok: false, message: (e as Error).message };
  }
}
