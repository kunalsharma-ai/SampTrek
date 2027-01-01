/**
 * One-click opening from SampConnect's "My applications" (docs/SAMPCONNECT_OPEN.md), against the stand-in
 * SampConnect in sampconnect-fixture.ts.
 */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { totp } from '../../src/auth/totp';
import { config } from '../../src/common/config';
import { PrismaClient } from '../../src/prisma/client';
import { openCookieDomain, SampConnectOpenService } from '../../src/sampconnect/open';
import { SampConnectService } from '../../src/sampconnect/sampconnect.service';
import { api, createApp, login, makeOrg, PASSWORD, resetDb, saveIntegration } from './helpers';
import { FakeSampConnect } from './sampconnect-fixture';

const WEB = config.webOrigins[0]!;
const API = `${config.publicBaseUrl}/api/v1`;

/** Cookies a response set, as name → value (cleared ones as ''). */
function cookiesOf(res: request.Response): Record<string, string> {
  const out: Record<string, string> = {};
  const raw = res.headers['set-cookie'] as unknown as string[] | undefined;
  for (const c of raw ?? []) {
    const [pair] = c.split(';');
    const i = pair!.indexOf('=');
    out[pair!.slice(0, i)] = decodeURIComponent(pair!.slice(i + 1));
  }
  return out;
}
const rawCookies = (res: request.Response) => (res.headers['set-cookie'] as unknown as string[] | undefined) ?? [];
const header = (c: Record<string, string>) => Object.entries(c).filter(([, v]) => v).map(([k, v]) => `${k}=${v}`).join('; ');

describe('SampConnect one-click opening (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  const fake = new FakeSampConnect();
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let acme: Awaited<ReturnType<typeof makeOrg>>;
  let globex: Awaited<ReturnType<typeof makeOrg>>;
  const http = () => request(app.getHttpServer());

  /** SampConnect's page: a form POST from its web address with the one-time code. */
  const click = (code: string | null, origin: string | null = fake.web) => {
    let r = http().post('/api/v1/sampconnect/open').type('form');
    if (origin !== null) r = r.set('Origin', origin);
    return r.send(code === null ? {} : { code });
  };
  /** The browser follows the 303 to /finish with its cookies (the reference, and a session if it has one). */
  const finish = (cookies: Record<string, string>) => http().get('/api/v1/sampconnect/open/finish').set('Cookie', header(cookies));
  const answer = (u: { id: string }, orgId: string, extra: Record<string, unknown> = {}) => ({ externalOrgId: orgId, externalUserId: u.id, sampconnectUserId: `c_${u.id}`, email: 'x@example.com', twoStep: false, ...extra });
  /** Whose session a response started (the normal session cookie). */
  const sessionOf = async (res: request.Response) => {
    const token = cookiesOf(res)[config.cookieName];
    if (!token) return null;
    const me = await http().get('/api/v1/auth/me').set('Cookie', `${config.cookieName}=${token}`).expect(200);
    return { token, id: me.body.user.id as string, organizationId: me.body.organization.id as string };
  };
  const message = (res: request.Response) => {
    expect(res.status).toBe(303);
    const loc = new URL(res.headers.location!);
    expect(loc.origin + loc.pathname).toBe(`${WEB}/sampconnect/open/message`);
    return loc.searchParams.get('r');
  };
  /** The whole click: POST, then /finish. A refusal already at the POST is returned as it is. */
  async function open(a: Record<string, unknown>, cookies: Record<string, string> = {}) {
    const code = fake.issueOpen(a);
    const post = await click(code).expect(303);
    if (post.headers.location !== `${API}/sampconnect/open/finish`) return post;
    const ref = cookiesOf(post)['samptrek_sc_open'];
    expect(ref).toBeTruthy();
    return finish({ ...cookies, samptrek_sc_open: ref! });
  }
  const signIn = async (email: string) => ({ [config.cookieName]: await login(app, email) });
  const accounts = () => prisma.user.count();

  beforeAll(async () => {
    ({ app, prisma } = await createApp());
    fake.install();
    await resetDb(prisma);
    await prisma.sampConnectOpen.deleteMany({});
    owner = await makeOrg(prisma, 'op-owner');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true } });
    acme = await makeOrg(prisma, 'op-acme');
    globex = await makeOrg(prisma, 'op-globex');
    await saveIntegration(prisma, owner.org.id, 'sampconnect', { SAMPCONNECT_PARTNER_URL: fake.base, SAMPCONNECT_PARTNER_KEY: 'pk_samptrek_test', SAMPCONNECT_ENABLED: 'on' });
  });
  afterAll(async () => {
    fake.uninstall();
    await app.close();
  });
  beforeEach(() => {
    SampConnectOpenService.limiter.reset();
    fake.openCodes.clear();
    fake.calls = [];
  });

  it('two people, each opened from their own SampConnect, land in their own accounts', async () => {
    for (const [u, org] of [[acme.users.PROJECT_MANAGER, acme.org], [globex.users.VIEWER, globex.org]] as const) {
      const post = await click(fake.issueOpen(answer(u, org.id))).expect(303);
      expect(post.headers.location).toBe(`${API}/sampconnect/open/finish`);
      const res = await finish({ samptrek_sc_open: cookiesOf(post)['samptrek_sc_open']! });
      expect(res.status).toBe(303);
      expect(res.headers.location).toBe(`${WEB}/`);
      expect(await sessionOf(res)).toMatchObject({ id: u.id, organizationId: org.id });
      // The reference is used up and its cookie cleared.
      expect(cookiesOf(res)['samptrek_sc_open']).toBe('');
    }
    // Audited with the method, and the sign-in itself says "sampconnect".
    const a = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'sampconnect.open', actorId: acme.users.PROJECT_MANAGER.id }, orderBy: { createdAt: 'desc' } });
    expect(a.organizationId).toBe(acme.org.id);
    expect(a.detail).toMatchObject({ method: 'sampconnect', outcome: 'signed_in', externalUserId: acme.users.PROJECT_MANAGER.id, sampconnectUserId: `c_${acme.users.PROJECT_MANAGER.id}` });
    const s = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'auth.sign_in', actorId: globex.users.VIEWER.id }, orderBy: { createdAt: 'desc' } });
    expect(s.detail).toEqual({ method: 'sampconnect' });
  });

  it('two companies with a person of the same name and email: each lands in their own company and account', async () => {
    const twinA = await prisma.user.create({ data: { organizationId: acme.org.id, email: 'sam@twins.test', name: 'Sam Twin', role: 'PROJECT_MANAGER', passwordHash: 'x' } });
    const twinB = await prisma.user.create({ data: { organizationId: globex.org.id, email: 'sam@twins.test', name: 'Sam Twin', role: 'PROJECT_MANAGER', passwordHash: 'x' } });
    const a = await sessionOf(await open(answer(twinA, acme.org.id, { email: 'sam@twins.test' })));
    const b = await sessionOf(await open(answer(twinB, globex.org.id, { email: 'sam@twins.test' })));
    expect(a).toMatchObject({ id: twinA.id, organizationId: acme.org.id });
    expect(b).toMatchObject({ id: twinB.id, organizationId: globex.org.id });
  });

  it('an email that matches another user does not change which account opens', async () => {
    const res = await open(answer(acme.users.VIEWER, acme.org.id, { email: globex.users.ADMIN.email }));
    expect(await sessionOf(res)).toMatchObject({ id: acme.users.VIEWER.id, organizationId: acme.org.id });
  });

  it('refuses a used code, an expired code, a code for another app, and a wrong or missing Origin', async () => {
    // Used: SampConnect answers once; the second POST of the same code is refused.
    const code = fake.issueOpen(answer(acme.users.VIEWER, acme.org.id));
    await click(code).expect(303);
    expect(message(await click(code))).toBe('expired');
    // Expired and another app's code.
    expect(message(await click(fake.issueOpen(answer(acme.users.VIEWER, acme.org.id), { ttlMs: -1 })))).toBe('expired');
    expect(message(await click(fake.issueOpen(answer(acme.users.VIEWER, acme.org.id), { app: 'sampforce' })))).toBe('expired');
    // Wrong and missing Origin: refused before SampConnect is even asked, so the code stays unused.
    const c2 = fake.issueOpen(answer(acme.users.VIEWER, acme.org.id));
    expect(message(await click(c2, 'https://evil.test'))).toBe('expired');
    expect(message(await click(c2, null))).toBe('expired');
    expect(message(await click(c2, WEB))).toBe('expired');
    expect(fake.openCodes.get(c2)!.used).toBe(false);
    expect(fake.count(/open\/exchange/)).toBe(4);
    // No code at all.
    expect(message(await click(null))).toBe('expired');
    // The reference works once.
    const post = await click(fake.issueOpen(answer(acme.users.VIEWER, acme.org.id))).expect(303);
    const ref = { samptrek_sc_open: cookiesOf(post)['samptrek_sc_open']! };
    expect((await finish(ref)).headers.location).toBe(`${WEB}/`);
    expect(message(await finish(ref))).toBe('expired');
    // An old reference (older than 60 seconds) and no reference.
    const old = await click(fake.issueOpen(answer(acme.users.VIEWER, acme.org.id))).expect(303);
    await prisma.sampConnectOpen.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(message(await finish({ samptrek_sc_open: cookiesOf(old)['samptrek_sc_open']! }))).toBe('expired');
    expect(message(await finish({}))).toBe('expired');
    const refusals = await prisma.auditEvent.findMany({ where: { action: 'sampconnect.open_refused' } });
    expect(refusals.map((r) => (r.detail as { why: string }).why)).toEqual(expect.arrayContaining(['wrong_origin', 'missing_origin', 'exchange_410_CODE_USED', 'exchange_410_CODE_EXPIRED', 'exchange_403_WRONG_APP', 'no_code']));
  });

  it('never logs or stores the code, and the key never leaves the server', async () => {
    const code = fake.issueOpen(answer(acme.users.VIEWER, acme.org.id));
    const post = await click(code).expect(303);
    expect(post.headers.location).not.toContain(code);
    expect(post.headers['cache-control']).toBe('no-store');
    expect(post.headers['referrer-policy']).toBe('no-referrer');
    const exch = fake.calls.find((c) => c.path === '/v1/partner/open/exchange')!;
    expect(exch).toMatchObject({ method: 'POST', body: { code }, auth: 'Bearer pk_samptrek_test' });
    const all = JSON.stringify([await prisma.auditEvent.findMany({}), await prisma.sampConnectOpen.findMany({})]);
    expect(all).not.toContain(code);
    expect(all).not.toContain('pk_samptrek_test');
    expect(all).not.toContain(cookiesOf(post)['samptrek_sc_open']);
    const rawOpen = rawCookies(post).find((c) => c.startsWith('samptrek_sc_open='))!;
    expect(rawOpen).toMatch(/HttpOnly/i);
    expect(rawOpen).toMatch(/SameSite=Lax/i);
    const fin = await finish({ samptrek_sc_open: cookiesOf(post)['samptrek_sc_open']! });
    expect(fin.headers['cache-control']).toBe('no-store');
    expect(fin.headers['referrer-policy']).toBe('no-referrer');
  });

  it('refuses an inactive user, a removed user, an inactive company and operator or Console accounts', async () => {
    const gone = await prisma.user.create({ data: { organizationId: acme.org.id, email: 'gone@acme.test', name: 'Gone', role: 'VIEWER', passwordHash: 'x', active: false } });
    expect(message(await open(answer(gone, acme.org.id)))).toBe('inactive');
    // Removed: no such account here any more.
    expect(message(await open({ ...answer(acme.users.VIEWER, acme.org.id), externalUserId: 'removed-user-id' }))).toBe('not_found');
    expect(message(await open(answer(acme.users.VIEWER, 'no-such-company')))).toBe('not_found');
    // The user belongs to another company than the one SampConnect named.
    expect(message(await open(answer(acme.users.VIEWER, globex.org.id)))).toBe('not_found');
    // A paused company.
    const paused = await makeOrg(prisma, 'op-paused');
    await prisma.organization.update({ where: { id: paused.org.id }, data: { status: 'SUSPENDED' } });
    expect(message(await open(answer(paused.users.ADMIN, paused.org.id)))).toBe('inactive');
    // Checked again at /finish: deactivated in the minute between the click and the finish.
    const post = await click(fake.issueOpen(answer(acme.users.VIEWER, acme.org.id))).expect(303);
    await prisma.user.update({ where: { id: acme.users.VIEWER.id }, data: { active: false } });
    expect(message(await finish({ samptrek_sc_open: cookiesOf(post)['samptrek_sc_open']! }))).toBe('inactive');
    await prisma.user.update({ where: { id: acme.users.VIEWER.id }, data: { active: true } });
    // The SampTrek Console's guests and the Super Admin use their own login.
    expect(message(await open({ ...answer(owner.users.ADMIN, acme.org.id), externalUserId: `operator:${owner.users.ADMIN.id}` }))).toBe('own_login');
    expect(message(await open(answer(owner.users.ADMIN, owner.org.id)))).toBe('own_login');
    const reasons = (await prisma.auditEvent.findMany({ where: { action: 'sampconnect.open_refused' } })).map((r) => (r.detail as { why: string }).why);
    expect(reasons).toEqual(expect.arrayContaining(['user_inactive', 'user_not_found', 'company_not_found', 'user_not_in_company', 'company_suspended', 'operator', 'platform_operator']));
  });

  it('a click never creates an account', async () => {
    const before = await accounts();
    await open({ externalOrgId: acme.org.id, externalUserId: 'brand-new-person', email: 'new@acme.test', twoStep: true });
    await open({ externalOrgId: 'brand-new-company', externalUserId: 'brand-new-person', email: 'new@new.test' });
    await open(answer(acme.users.ADMIN, acme.org.id));
    expect(await accounts()).toBe(before);
    expect(await prisma.organization.count({ where: { id: 'brand-new-company' } })).toBe(0);
  });

  it('keeps the session of the same person, and moves the same person from another company', async () => {
    const mine = await signIn(acme.users.PROJECT_MANAGER.email);
    const kept = await open(answer(acme.users.PROJECT_MANAGER, acme.org.id), mine);
    expect(kept.headers.location).toBe(`${WEB}/`);
    expect(cookiesOf(kept)[config.cookieName]).toBeUndefined();
    // Same person (same email) signed in to their account in Acme opens their Globex account.
    const sam = await prisma.user.findFirstOrThrow({ where: { email: 'sam@twins.test', organizationId: acme.org.id } });
    const samG = await prisma.user.findFirstOrThrow({ where: { email: 'sam@twins.test', organizationId: globex.org.id } });
    await prisma.user.updateMany({ where: { email: 'sam@twins.test' }, data: { passwordHash: (await prisma.user.findUniqueOrThrow({ where: { id: acme.users.ADMIN.id } })).passwordHash } });
    const samSession = { [config.cookieName]: (await http().post('/api/v1/auth/login').send({ email: 'sam@twins.test', password: PASSWORD, organization: 'op-acme' }).expect(200)).body.token };
    const moved = await open(answer(samG, globex.org.id), samSession);
    expect(await sessionOf(moved)).toMatchObject({ id: samG.id, organizationId: globex.org.id });
    expect(sam.id).not.toBe(samG.id);
  });

  it('asks a different signed-in person first, and nothing changes until Yes', async () => {
    const a = await signIn(acme.users.ADMIN.email);
    const res = await open(answer(acme.users.VIEWER, acme.org.id), a);
    expect(res.headers.location).toBe(`${WEB}/sampconnect/open/confirm`);
    expect(cookiesOf(res)[config.cookieName]).toBeUndefined();
    const confirm = { samptrek_sc_confirm: cookiesOf(res)['samptrek_sc_confirm']! };
    expect(rawCookies(res).find((c) => c.startsWith('samptrek_sc_confirm='))).toMatch(/HttpOnly/i);
    // The page reads the question with the browser's cookies.
    const q = (await http().get('/api/v1/sampconnect/open/question').set('Cookie', header({ ...a, ...confirm })).expect(200)).body;
    expect(q).toMatchObject({ state: 'ask', current: { name: 'ADMIN', email: acme.users.ADMIN.email }, next: { name: 'VIEWER', email: acme.users.VIEWER.email } });
    expect(q.csrf).toBeTruthy();
    // Another browser (without A's session) cannot read it.
    expect((await http().get('/api/v1/sampconnect/open/question').set('Cookie', header(confirm)).expect(200)).body).toEqual({ state: 'expired' });
    // A still works, and Yes without the token, with a wrong token, or from another page changes nothing.
    await http().get('/api/v1/auth/me').set('Cookie', header(a)).expect(200);
    const yes = (csrf: string | null, origin: string | null = WEB) => {
      let r = http().post('/api/v1/sampconnect/open/switch').type('form').set('Cookie', header({ ...a, ...confirm }));
      if (origin) r = r.set('Origin', origin);
      return r.send(csrf === null ? {} : { csrf });
    };
    for (const bad of [await yes(null), await yes('wrong'), await yes(q.csrf, 'https://evil.test'), await yes(q.csrf, null)]) {
      expect(message(bad)).toBe('expired');
      expect(cookiesOf(bad)[config.cookieName]).toBeUndefined();
    }
    // Yes: A's session ends first, then B's starts.
    const ok = await yes(q.csrf).expect(303);
    expect(ok.headers.location).toBe(`${WEB}/`);
    const raw = rawCookies(ok).filter((c) => c.startsWith(`${config.cookieName}=`));
    expect(raw[0]).toMatch(new RegExp(`^${config.cookieName}=;`));
    expect(await sessionOf(ok)).toMatchObject({ id: acme.users.VIEWER.id });
    // Used once.
    expect(message(await yes(q.csrf))).toBe('expired');
    const out = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'auth.sign_out', actorId: acme.users.ADMIN.id }, orderBy: { createdAt: 'desc' } });
    expect(out.detail).toMatchObject({ reason: 'sampconnect_switch' });

    // No: A stays.
    const again = await open(answer(acme.users.VIEWER, acme.org.id), a);
    const c2 = { samptrek_sc_confirm: cookiesOf(again)['samptrek_sc_confirm']! };
    const q2 = (await http().get('/api/v1/sampconnect/open/question').set('Cookie', header({ ...a, ...c2 })).expect(200)).body;
    const no = await http().post('/api/v1/sampconnect/open/cancel').type('form').set('Origin', WEB).set('Cookie', header({ ...a, ...c2 })).send({ csrf: q2.csrf }).expect(303);
    expect(no.headers.location).toBe(`${WEB}/`);
    expect(cookiesOf(no)[config.cookieName]).toBeUndefined();
    await http().get('/api/v1/auth/me').set('Cookie', header(a)).expect(200);
    expect((await http().get('/api/v1/sampconnect/open/question').set('Cookie', header({ ...a, ...c2 })).expect(200)).body).toEqual({ state: 'expired' });
  });

  it('asks for this app’s own two-step code when SampConnect did not check two steps, and not when it did', async () => {
    const pm = globex.users.PROJECT_MANAGER;
    const me = api(app, await login(app, pm.email));
    const s = (await me.post('/auth/mfa/setup').expect(200)).body;
    await me.post('/auth/mfa/enable', { code: totp(s.secret) }).expect(200);
    await prisma.user.update({ where: { id: pm.id }, data: { mfaLastStep: null } });

    // twoStep false: no session yet, the sign-in page asks for the code.
    const ask = await open(answer(pm, globex.org.id, { twoStep: false }));
    expect(ask.headers.location).toBe(`${WEB}/login?step=code`);
    expect(cookiesOf(ask)[config.cookieName]).toBeUndefined();
    const mfa = cookiesOf(ask)['projexa_mfa'];
    expect(mfa).toBeTruthy();
    const done = await http().post('/api/v1/auth/login/mfa').set('Cookie', `projexa_mfa=${mfa}`).send({ code: totp(s.secret) }).expect(200);
    expect(done.body.user.id).toBe(pm.id);
    const signIn = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'auth.sign_in', actorId: pm.id }, orderBy: { createdAt: 'desc' } });
    expect(signIn.detail).toEqual({ method: 'sampconnect' });

    // twoStep true: straight in.
    const straight = await open(answer(pm, globex.org.id, { twoStep: true }));
    expect(straight.headers.location).toBe(`${WEB}/`);
    expect(await sessionOf(straight)).toMatchObject({ id: pm.id });
  });

  it('SampConnect cannot be reached or is not updated: "couldn’t check", and nothing breaks', async () => {
    fake.failures.push({ re: /open\/exchange/, status: 502, body: { error: { code: 'BAD_GATEWAY', message: 'down' } }, times: 1 });
    expect(message(await click(fake.issueOpen(answer(acme.users.VIEWER, acme.org.id))))).toBe('unreachable');
    fake.noOpen = true;
    expect(message(await click(fake.issueOpen(answer(acme.users.VIEWER, acme.org.id))))).toBe('unreachable');
    fake.noOpen = false;
  });

  it('is rate limited', async () => {
    for (let i = 0; i < 30; i++) await click('nope').expect(303);
    expect(message(await click('nope'))).toBe('busy');
  });

  it('tells SampConnect the open address on save or test, and a 404 never breaks the chat connection', async () => {
    const sa = api(app, await login(app, owner.users.ADMIN.email));
    const ok = (await sa.post('/super-admin/sampconnect/test').expect(200)).body;
    expect(ok.ok).toBe(true);
    expect(fake.openUrl).toBe(`${WEB}/sampconnect/open`);
    expect(ok.message).toContain('One-click opening from SampConnect My applications is on.');
    const put = fake.calls.find((c) => c.path === '/v1/partner/me/open')!;
    expect(put).toMatchObject({ method: 'PUT', auth: 'Bearer pk_samptrek_test', body: { openUrl: `${WEB}/sampconnect/open` } });
    // An older SampConnect: still connected, and asked again later by the minute job.
    fake.noOpen = true;
    const old = (await sa.post('/super-admin/sampconnect/test').expect(200)).body;
    expect(old.ok).toBe(true);
    expect(old.message).toContain('does not have one-click opening yet');
    fake.noOpen = false;
    fake.calls = [];
    const svc = app.get(SampConnectService);
    expect((await svc.reportOpenUrl()).ok).toBe(true);
    expect(fake.count(/\/v1\/partner\/me\/open$/, 'PUT')).toBe(1);
  });

  it('the normal login page still works', async () => {
    const r = await http().post('/api/v1/auth/login').send({ email: acme.users.ADMIN.email, password: PASSWORD }).expect(200);
    expect(r.body.user.id).toBe(acme.users.ADMIN.id);
    await http().post('/api/v1/auth/login').send({ email: acme.users.ADMIN.email, password: 'wrong' }).expect(401);
    const s = await prisma.auditEvent.findFirstOrThrow({ where: { action: 'auth.sign_in', actorId: acme.users.ADMIN.id }, orderBy: { createdAt: 'desc' } });
    expect(s.detail).toBeNull();
  });

  it('picks the cookie domain that reaches the API address from the web address', () => {
    expect(openCookieDomain('samptrek.sampledge.com', 'api.samptrek.sampledge.com')).toBe('samptrek.sampledge.com');
    expect(openCookieDomain('app.example.com', 'api.example.com')).toBe('example.com');
    expect(openCookieDomain('samptrek.example.com', 'samptrek.example.com')).toBeUndefined();
    expect(openCookieDomain('localhost', 'localhost')).toBeUndefined();
    expect(openCookieDomain('one.test', 'other.dev')).toBeUndefined();
    expect(openCookieDomain('10.0.0.1', '10.0.0.2')).toBeUndefined();
  });
});
