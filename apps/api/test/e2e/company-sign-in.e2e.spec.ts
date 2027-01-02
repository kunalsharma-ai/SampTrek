import { INestApplication } from '@nestjs/common';
import { createHash, generateKeyPairSync, sign } from 'crypto';
import request from 'supertest';
import { b64url } from '../../src/auth/oidc';
import { CompanyOidcService } from '../../src/company-sign-in/company-oidc';
import { companyLimiter, ownPath } from '../../src/company-sign-in/company-sign-in';
import { LISTS, manifest, scopeOf } from '../../src/master/manifest';
import { oidcStatusSchema } from '../../src/master/oidc';
import { signRequest } from '../../src/master/signing';
import { PrismaClient } from '../../src/prisma/client';
import { MailService } from '../../src/mail/mail.service';
import { identityAccountsSchema, identityStateResultSchema } from '../../src/master/identity';
import { trialStartResultSchema } from '../../src/master/trial';
import { manifestSchema } from './master-contract';
import { createApp, login, makeOrg, PASSWORD, resetDb, saveIntegration } from './helpers';

const ISSUER = 'https://login.company.test/realms/main';
const SECRET = 'client-secret-1';
const rsa = generateKeyPairSync('rsa', { modulusLength: 2048 });
const stranger = generateKeyPairSync('rsa', { modulusLength: 2048 });
const master = generateKeyPairSync('ed25519');
const jwk = { ...rsa.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256' };
const idToken = (claims: object, key = rsa.privateKey) => {
  const t = `${b64url(JSON.stringify({ alg: 'RS256', kid: 'k1' }))}.${b64url(JSON.stringify(claims))}`;
  return `${t}.${b64url(sign('RSA-SHA256', Buffer.from(t), key))}`;
};
type Claims = Record<string, unknown>;

/** One Sampledge account for every application (docs/COMPANY_SIGN_IN.md). */
describe('Signing in with a Sampledge account (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let acme: Awaited<ReturnType<typeof makeOrg>>;
  let key = rsa.privateKey;
  let claims: Claims = {};
  const mails: { to: string[]; subject: string; text: string }[] = [];
  /** What each sign-in under way asked for: the nonce, by its PKCE challenge. */
  const asked = new Map<string, string>();
  const ask = (to: URL) => asked.set(to.searchParams.get('code_challenge') ?? '', to.searchParams.get('nonce') ?? '');
  const http = () => request(app.getHttpServer());
  const call = (method: 'GET' | 'POST', path: string, data?: object) => {
    const body = data ? JSON.stringify(data) : '';
    const auth = signRequest({ privateKey: master.privateKey, keyId: 'k', app: 'samptrek', actor: { id: 'm1', name: 'Master Person' }, scope: scopeOf(method, path) ?? 'x', method, path: `/api/v1/master/v1/${path}`, body });
    const r = (method === 'GET' ? http().get(`/api/v1/master/v1/${path}`) : http().post(`/api/v1/master/v1/${path}`).set('Content-Type', 'application/json')).set('Authorization', `Bearer ${auth}`);
    return body ? r.send(body) : r;
  };
  const status = async () => oidcStatusSchema.parse((await call('GET', 'oidc').expect(200)).body);
  const settings = { enabled: true, issuer: ISSUER, clientId: 'samptrek', buttons: [{ id: 'google', name: 'Google' }], newAccounts: 'off' as string };
  const save = async (o: object = {}) => (await call('POST', 'oidc', { baseVersion: (await status()).version, settings: { ...settings, ...o } }).expect(200)).body as { outcome: string; fields?: Record<string, string>; message: string };
  const cookies = (r: request.Response) => ((r.headers['set-cookie'] ?? []) as unknown as string[]).map((c) => c.split(';')[0]!).filter((c) => !c.endsWith('='));
  const begin = async (q = 'button=google') => {
    const r = await http().get(`/api/v1/auth/company/start?${q}`).expect(302);
    const to = new URL(r.headers.location!);
    ask(to);
    return { to, cookie: cookies(r), state: to.searchParams.get('state') ?? '' };
  };
  const back = (b: { cookie: string[]; state: string }, q = 'code=abc') => http().get(`/api/v1/auth/company/callback?state=${b.state}&${q}`).set('Cookie', b.cookie).expect(302);
  const person = (email: string, sub: string, o: Claims = {}) => { claims = { iss: ISSUER, aud: 'samptrek', sub, email, email_verified: true, name: 'Pat Person', ...o }; };
  const signIn = async (q?: string) => { const r = await back(await begin(q)); return { to: decodeURIComponent(r.headers.location!.replace(/\+/g, ' ')), cookie: cookies(r) }; };
  const session = (c: string[]) => c.some((x) => x.startsWith('projexa_token='));
  const me = (c: string[]) => http().get('/api/v1/auth/me').set('Cookie', c);

  const HOME = 'http://web.samptrek.test/';
  const CHOOSE = 'http://web.samptrek.test/login/company';
  const choose = (c: string[], data: object) => http().post('/api/v1/auth/company/choose').set('Cookie', c).send(data);
  const step = async (c: string[]) => (await http().get('/api/v1/auth/company/step').set('Cookie', c).expect(200)).body;
  const find = async (sub: string, email: string | null, issuer = ISSUER) => identityAccountsSchema.parse((await call('POST', 'identity/find', { issuer, sub, email }).expect(200)).body).accounts;
  const state = async (sub: string, active: boolean, at: string) => identityStateResultSchema.parse((await call('POST', 'identity/state', { issuer: ISSUER, sub, active, at }).expect(200)).body);
  const logoutToken = (o: Claims = {}, k = rsa.privateKey) => { const now = Math.floor(Date.now() / 1000); return idToken({ iss: ISSUER, aud: 'samptrek', iat: now, exp: now + 120, jti: `j${Math.random()}`, events: { 'http://schemas.openid.net/event/backchannel-logout': {} }, ...o }, k); };
  const backchannel = (token: string) => http().post('/api/v1/auth/company/backchannel').type('form').send({ logout_token: token });
  const passwordLogin = (email: string) => http().post('/api/v1/auth/login').send({ email, password: PASSWORD });
  const verified = (id: string) => prisma.user.update({ where: { id }, data: { emailVerifiedAt: new Date() } });

  beforeAll(async () => {
    process.env.WEB_ORIGIN = 'http://web.samptrek.test';
    process.env.MASTER_CONSOLE_KEYS = `k=${master.publicKey.export({ type: 'spki', format: 'pem' }).toString().split('\n')[1]}`;
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all(['CompanyOidc', 'CompanyOidcStep', 'CompanyOidcEvent', 'SampledgePerson', 'SampledgeSession', 'MasterCommand'].map((name) => prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })));
    owner = await makeOrg(prisma, 'c-owner');
    acme = await makeOrg(prisma, 'c-acme');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true, emailVerifiedAt: new Date() } });
    await saveIntegration(prisma, owner.org.id, 'smtp', { SMTP_USER: 'a@b.test', SMTP_PASS: 'x' });
    app.get(MailService).transport = async (_from, m) => { mails.push({ to: m.to, subject: m.subject, text: m.text ?? '' }); return { messageId: 'x' }; };
    app.get(CompanyOidcService).http = async (url, init) => {
      const json = (code: number, body: unknown) => ({ status: code, json: async () => body });
      if (url === `${ISSUER}/.well-known/openid-configuration`) return json(200, { issuer: ISSUER, authorization_endpoint: `${ISSUER}/auth`, token_endpoint: `${ISSUER}/token`, jwks_uri: `${ISSUER}/keys`, end_session_endpoint: `${ISSUER}/logout` });
      if (url === `${ISSUER}/keys`) return json(200, { keys: [jwk] });
      if (url === `${ISSUER}/token`) {
        if (init!.headers!.Authorization !== `Basic ${Buffer.from(`samptrek:${SECRET}`).toString('base64')}`) return json(401, { error: 'invalid_client' });
        const b = new URLSearchParams(init!.body);
        const nonce = asked.get(createHash('sha256').update(b.get('code_verifier')!).digest('base64url'));
        if (b.get('code') !== 'abc' || !nonce) return json(400, { error: 'invalid_grant' });
        const now = Math.floor(Date.now() / 1000);
        return json(200, { id_token: idToken({ iat: now, exp: now + 300, nonce, ...claims }, key) });
      }
      return json(404, {});
    };
  });
  beforeEach(() => { companyLimiter.reset(); key = rsa.privateKey; });
  afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; await app.close(); });

  it('is off until it is set up, and the secret never comes back', async () => {
    expect((await http().get('/api/v1/auth/company/options').expect(200)).body).toEqual({ buttons: [], registerUrl: null });
    expect((await http().get('/api/v1/auth/company/start?button=google').expect(302)).headers.location).toContain('/login?sso_error=');
    const s = await status();
    expect(s).toMatchObject({ source: 'none', live: false, hasSecret: false, newAccounts: 'off' });
    expect(s.newAccountChoices.map((c) => c.value)).toEqual(['off']);
    expect(manifestSchema.parse(manifest())).toMatchObject({ oidc: { readScope: 'oidc.read', writeScope: 'oidc.write' }, identity: { readScope: 'identity.read', writeScope: 'identity.write', startUrl: expect.stringMatching(/\/api\/v1\/auth\/company\/start$/) } });
    expect(LISTS.some((l) => (l.resource as string) === 'oidc')).toBe(false);

    expect((await save()).fields).toHaveProperty('clientSecret');
    expect((await save({ clientSecret: SECRET, newAccounts: 'approval' })).fields).toHaveProperty('newAccounts');
    expect((await save({ clientSecret: 'wrong' })).outcome).toBe('applied');
    expect((await call('POST', 'oidc/test', {}).expect(200)).body).toMatchObject({ ok: false, message: expect.stringContaining('client secret') });
    const old = (await status()).version;
    expect((await save({ clientSecret: SECRET })).outcome).toBe('applied');
    expect((await call('POST', 'oidc/test', {}).expect(200)).body).toMatchObject({ ok: true, status: { lastTest: { ok: true } } });
    expect((await call('POST', 'oidc', { baseVersion: old, settings }).expect(200)).body.outcome).toBe('conflict');
    // The stored secret goes to no other server or client.
    expect((await save({ issuer: 'https://evil.test' })).fields).toHaveProperty('clientSecret');
    expect((await save({ clientId: 'other' })).fields).toHaveProperty('clientSecret');
    expect((await save()).outcome).toBe('applied');
    const everything = JSON.stringify([await status(), await prisma.companyOidc.findMany(), await prisma.auditEvent.findMany({ where: { action: { startsWith: 'console.oidc' } } })]);
    expect(everything).not.toContain(SECRET);
    expect(await prisma.auditEvent.count({ where: { action: 'console.oidc_settings', actorId: 'master:m1' } })).toBe(3);
    expect((await http().get('/api/v1/auth/company/options').expect(200)).body).toEqual({ buttons: [{ id: 'google', name: 'Google' }], registerUrl: 'https://www.sampledge.com/register?product=samptrek' });
  });

  it('refuses private addresses and plain http in production', async () => {
    const svc = app.get(CompanyOidcService);
    const before = { env: process.env.NODE_ENV, resolve: svc.resolve };
    try {
      process.env.NODE_ENV = 'production';
      svc.resolve = async () => ['10.0.0.5'];
      await expect(svc.discover(ISSUER)).rejects.toThrow('private network');
      await expect(svc.discover('http://login.company.test')).rejects.toThrow('https://');
      await expect(svc.discover('https://[::1]')).rejects.toThrow('private network');
      svc.resolve = async () => ['93.184.216.34'];
      await expect(svc.discover(ISSUER)).resolves.toMatchObject({ issuer: ISSUER });
    } finally { process.env.NODE_ENV = before.env; svc.resolve = before.resolve; }
  });

  it('asks for the password once when the account’s email was never confirmed, then goes by the person', async () => {
    const pm = acme.users.PROJECT_MANAGER;
    person(pm.email, 's-pm');
    const b = await begin();
    expect(b.to.searchParams.get('kc_idp_hint')).toBe('google');
    const r = await back(b);
    expect(r.headers.location).toBe(CHOOSE);
    const c = cookies(r);
    expect(await step(c)).toEqual({ kind: 'accounts', email: pm.email, accounts: [{ id: pm.id, organization: 'c-acme', name: 'PROJECT_MANAGER', password: true }] });
    await choose(c, { account: pm.id }).expect(401);
    await choose(c, { account: pm.id, password: 'not it' }).expect(401);
    await choose(c, { account: acme.users.ADMIN.id, password: PASSWORD }).expect(401); // somebody else's
    expect(await prisma.sampledgeLink.count()).toBe(0);
    const ok = await choose(c, { account: pm.id, password: PASSWORD }).expect(200);
    expect((await me(cookies(ok)).expect(200)).body.user.email).toBe(pm.email);
    await choose(c, { account: pm.id, password: PASSWORD }).expect(401); // once

    // From now on by the person, also when their email changes. Whoever gets that email next gets nothing for free.
    person('renamed@else.test', 's-pm');
    const again = await signIn();
    expect(again.to).toBe(HOME);
    await me(again.cookie).expect(200);
    person(pm.email, 's-somebody-else');
    expect((await signIn()).to).toBe(CHOOSE);
    expect(await prisma.sampledgeLink.count({ where: { userId: pm.id } })).toBe(1);
    await passwordLogin(pm.email).expect(200); // the old way still works

    // Five wrong passwords end the step.
    const v = acme.users.VIEWER;
    person(v.email, 's-v');
    const vc = cookies(await back(await begin()));
    for (let i = 0; i < 6; i++) await choose(vc, { account: v.id, password: 'no' }).expect(401);
    await choose(vc, { account: v.id, password: PASSWORD }).expect(401);
  });

  it('believes only a valid, fresh answer for the browser that asked', async () => {
    const u = acme.users.VIEWER;
    await prisma.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    const bad = async (o: Claims, text: RegExp) => { person(u.email, 's-v', o); const r = await signIn(); expect(r.to).toMatch(text); expect(session(r.cookie)).toBe(false); };
    await bad({ nonce: 'other' }, /not valid/);
    await bad({ aud: 'someone-else' }, /not valid/);
    await bad({ iss: 'https://evil.test' }, /not valid/);
    await bad({ exp: 1 }, /not valid/);
    await bad({ email_verified: false }, /not confirmed/);
    await bad({ email_verified: 'true' }, /not confirmed/);
    key = stranger.privateKey;
    await bad({}, /not valid/);
    key = rsa.privateKey;

    person(u.email, 's-v');
    const b = await begin();
    expect((await back({ cookie: [], state: b.state })).headers.location).toContain('sso_error');
    expect((await back({ ...b, state: 'x' })).headers.location).toContain('sso_error');
    const b2 = await begin();
    expect((await back(b2)).headers.location).toBe(HOME);
    expect((await back(b2)).headers.location).toContain('sso_error'); // used
    const b3 = await begin();
    expect((await http().get(`/api/v1/auth/company/callback?state=${b3.state}&error=access_denied`).set('Cookie', b3.cookie)).headers.location).toContain('cancelled');
  });

  it('links a confirmed email at once, tells the person, and links one time from two tabs', async () => {
    const a = acme.users.ADMIN;
    await verified(a.id);
    person(a.email.toUpperCase(), 's-a');
    const tabs = [await begin(), await begin()];
    for (const tab of await Promise.all(tabs.map((b) => back(b)))) expect(tab.headers.location).toBe(HOME);
    expect(mails.filter((m) => m.to.includes(a.email) && /connected/.test(m.subject))).toHaveLength(1);
    expect(await prisma.auditEvent.count({ where: { action: 'sso.link', entityId: a.id } })).toBe(1);
    await expect(prisma.user.findUniqueOrThrow({ where: { id: a.id } })).resolves.toMatchObject({ email: a.email, role: 'ADMIN' });
  });

  it('starts at once for the website, and returns only to a page of SampTrek', async () => {
    person(acme.users.ADMIN.email, 's-a');
    const b = await begin(`login_hint=${encodeURIComponent(acme.users.ADMIN.email)}&return=${encodeURIComponent('/projects?x=1')}`);
    expect(b.to.searchParams.get('login_hint')).toBe(acme.users.ADMIN.email);
    expect(b.to.searchParams.has('kc_idp_hint')).toBe(false);
    expect((await back(b)).headers.location).toBe('http://web.samptrek.test/projects?x=1');
    for (const bad of ['https://evil.test', '//evil.test', '/\\evil.test', '/\t/evil.test', '/x\\y', 'javascript:alert(1)', '/..//evil.test', '', ['/a', '/b']]) expect(ownPath(bad)).toBe(null);
    expect((await signIn('return=//evil.test')).to).toBe(HOME);
  });

  it('keeps every guard of the ordinary sign-in, and answers for a Super Admin as if there were none', async () => {
    const boss = owner.users.ADMIN;
    person(boss.email, 's-super');
    const r = await back(await begin());
    expect(r.headers.location).toBe(CHOOSE);
    expect(await step(cookies(r))).toEqual({ kind: 'unknown', email: boss.email, registerUrl: 'https://www.sampledge.com/register?product=samptrek' });
    expect(await find('s-super', boss.email)).toEqual([]);
    expect(await prisma.sampledgeLink.count({ where: { userId: boss.id } })).toBe(0);
    const bossToken = await login(app, boss.email);
    await http().post('/api/v1/auth/company/connect').set('Authorization', `Bearer ${bossToken}`).send({ password: PASSWORD }).expect(403);

    const v = acme.users.VIEWER;
    person(v.email, 's-v');
    await prisma.organization.update({ where: { id: acme.org.id }, data: { ssoConfig: { providers: { google: true }, domains: ['x.test'], ssoOnly: true } } });
    expect((await signIn()).to).toContain('its own Google, Microsoft or Zoho');
    await prisma.organization.update({ where: { id: acme.org.id }, data: { ssoConfig: {}, status: 'SUSPENDED' } });
    expect((await signIn()).to).toContain('is paused');
    expect(await find('s-v', v.email)).toMatchObject([{ status: 'suspended', linked: true }]);
    await prisma.organization.update({ where: { id: acme.org.id }, data: { status: 'ACTIVE' } });
    await prisma.user.update({ where: { id: v.id }, data: { active: false } });
    expect((await signIn()).to).toContain('not active');
    await prisma.user.update({ where: { id: v.id }, data: { active: true, mfaEnabledAt: new Date(), mfaSecret: 'x' } });
    const m = await signIn();
    expect(m.to).toBe('http://web.samptrek.test/login?step=code');
    await me(m.cookie).expect(401);
    await prisma.user.update({ where: { id: v.id }, data: { mfaEnabledAt: null, mfaSecret: null } });
  });

  it('creates nothing for someone without an account', async () => {
    const before = [await prisma.user.count(), await prisma.organization.count(), await prisma.sampledgeLink.count()];
    person('new@fresh.test', 's-new');
    expect((await signIn()).to).toBe(CHOOSE);
    expect([await prisma.user.count(), await prisma.organization.count(), await prisma.sampledgeLink.count()]).toEqual(before);
  });

  it('lets a person in several companies choose, among their own only', async () => {
    const beta = await makeOrg(prisma, 'c-beta');
    const email = 'two@people.test';
    await prisma.user.updateMany({ where: { id: { in: [beta.users.VIEWER.id] } }, data: { email, emailVerifiedAt: new Date() } });
    const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: acme.users.ADMIN.id } });
    const second = await prisma.user.create({ data: { organizationId: acme.org.id, email, name: 'Two', role: 'VIEWER', passwordHash, passwordSetAt: new Date() } });
    person(email, 's-two');
    let c = cookies(await back(await begin()));
    expect((await step(c)).accounts.map((a: { organization: string; password: boolean }) => [a.organization, a.password])).toEqual([['c-beta', false], ['c-acme', true]]);
    await choose(c, { account: second.id }).expect(401);
    await choose(c, { account: acme.users.ADMIN.id }).expect(401);
    const r = await choose(c, { account: second.id, password: PASSWORD }).expect(200);
    expect((await me(cookies(r))).body.organization.slug).toBe('c-acme');
    c = cookies(await back(await begin()));
    await choose(c, { account: beta.users.VIEWER.id }).expect(200);
    expect(await prisma.sampledgeLink.count({ where: { subject: 's-two' } })).toBe(2);
    expect((await find('s-two', null)).map((a) => [a.client?.name, a.status, a.linked])).toEqual([['c-beta', 'active', true], ['c-acme', 'active', true]]);
  });

  it('accepts an invitation with a Sampledge account of the same email', async () => {
    const admin = `Bearer ${await login(app, acme.users.ADMIN.email)}`;
    const invited = (await http().post('/api/v1/team').set('Authorization', admin).send({ email: 'inv@acme.test', name: 'Inv', role: 'VIEWER' }).expect(201)).body;
    const token = new URL(invited.inviteUrl).searchParams.get('token');
    const go = async () => {
      const r = await http().post('/api/v1/auth/company/invitation').send({ token }).expect(200);
      const to = new URL(r.body.url); ask(to);
      return back({ cookie: cookies(r), state: to.searchParams.get('state')! });
    };
    person('other@acme.test', 's-other');
    expect(decodeURIComponent((await go()).headers.location!)).toContain('The invitation is for inv@acme.test');
    person('inv@acme.test', 's-inv');
    const r = await go();
    expect(r.headers.location).toBe(HOME);
    await me(cookies(r)).expect(200);
    expect(decodeURIComponent((await go()).headers.location!)).toContain('already used');
    // No password of its own yet, so it cannot be cut off, neither by the person nor by their admin.
    await http().delete('/api/v1/auth/company/link').set('Cookie', cookies(r)).expect(400);
    await http().delete(`/api/v1/sso-identities/sampledge-${invited.id}`).set('Authorization', admin).expect(400);
  });

  it('connects another email under the profile after the password, and disconnects again', async () => {
    const beta = await prisma.user.findFirstOrThrow({ where: { email: 'project_manager@c-beta.test' } });
    const auth = `Bearer ${await login(app, beta.email)}`;
    const own = async () => (await http().get('/api/v1/auth/company/link').set('Authorization', auth).expect(200)).body;
    expect(await own()).toEqual({ offered: true, linked: null, hasPassword: true });
    await http().post('/api/v1/auth/company/connect').send({ password: PASSWORD }).expect(401);
    await http().post('/api/v1/auth/company/connect').set('Authorization', auth).send({ password: 'wrong' }).expect(400);
    const go = async () => {
      const r = await http().post('/api/v1/auth/company/connect').set('Authorization', auth).send({ password: PASSWORD }).expect(200);
      const to = new URL(r.body.url); ask(to);
      return (await back({ cookie: cookies(r), state: to.searchParams.get('state')! })).headers.location;
    };
    person('private@home.test', 's-home');
    expect(await go()).toBe('http://web.samptrek.test/account/security?sampledge=connected');
    expect((await own()).linked).toMatchObject({ email: 'private@home.test' });
    const s = await signIn();
    expect(s.to).toBe(HOME);
    await http().delete('/api/v1/auth/company/link').set('Authorization', auth).expect(200);
    await me(s.cookie).expect(401);
    expect((await own()).linked).toBe(null);
    expect((await signIn()).to).toBe(CHOOSE);
  });

  it('logs out on both sides, and when the identity server says so', async () => {
    person(acme.users.ADMIN.email, 's-a', { sid: 'sid-1' });
    const one = await signIn();
    const out = await http().post('/api/v1/auth/logout').set('Cookie', one.cookie).expect(200);
    const next = new URL(out.body.next);
    expect(next.origin + next.pathname).toBe(`${ISSUER}/logout`);
    expect(next.searchParams.get('post_logout_redirect_uri')).toBe('http://web.samptrek.test/login');
    expect(next.searchParams.get('id_token_hint')!.split('.')).toHaveLength(3);
    await me(one.cookie).expect(401);
    const plain = cookies(await passwordLogin(acme.users.ADMIN.email));
    expect((await http().post('/api/v1/auth/logout').set('Cookie', plain)).body).toEqual({ ok: true });

    const a = (await signIn()).cookie;
    person(acme.users.ADMIN.email, 's-a', { sid: 'sid-2' });
    const b = (await signIn()).cookie;
    const ends = { sid: 'sid-1', sub: 's-a' };
    const used = logoutToken(ends);
    for (const bad of [logoutToken({ ...ends, iat: 1 }), logoutToken({ ...ends, aud: 'sampcrew' }), logoutToken({ ...ends, iss: 'https://evil.test' }), logoutToken({ ...ends, events: {} }), logoutToken({ ...ends, nonce: 'n' }), logoutToken({ ...ends, jti: undefined }), logoutToken({}), logoutToken(ends, stranger.privateKey), 'x', 'a.b.c']) await backchannel(bad).expect(400);
    await me(a).expect(200);
    await backchannel(used).expect(200);
    await me(a).expect(401);
    await me(b).expect(200);
    person(acme.users.ADMIN.email, 's-a', { sid: 'sid-1' });
    const c = (await signIn()).cookie;
    await backchannel(used).expect(400); // used before
    await me(c).expect(200);
    const pw = cookies(await passwordLogin(acme.users.ADMIN.email));
    await backchannel(logoutToken({ sub: 's-a' })).expect(200);
    await me(b).expect(401);
    await me(c).expect(401);
    await me(pw).expect(200); // not a session of that server
  });

  it('suspends a person everywhere, and brings back what was there', async () => {
    const v = acme.users.VIEWER;
    person(v.email, 's-v');
    const s = (await signIn()).cookie;
    const admin = `Bearer ${await login(app, acme.users.ADMIN.email)}`;
    const pw = cookies(await passwordLogin(v.email));
    expect(await state('s-v', false, '2027-01-02T10:00:00.000Z')).toEqual({ ok: true, accounts: 1 });
    await me(s).expect(401);
    await me(pw).expect(401);
    expect((await passwordLogin(v.email).expect(401)).body.message).toContain('suspended');
    expect((await signIn()).to).toContain('suspended');
    expect(await find('s-v', null)).toMatchObject([{ id: v.id, status: 'suspended', linked: true }]);
    await http().delete(`/api/v1/sso-identities/sampledge-${v.id}`).set('Authorization', admin).expect(400);
    await state('s-v', true, '2027-01-02T09:00:00.000Z'); // older
    await passwordLogin(v.email).expect(401);
    await state('s-v', false, '2027-01-02T10:00:00.000Z'); // sent again
    await state('s-v', true, '2027-01-02T11:00:00.000Z');
    await passwordLogin(v.email).expect(200);
    expect((await signIn()).to).toBe(HOME);
    expect(await prisma.auditEvent.findMany({ where: { action: { startsWith: 'sampledge.' } }, orderBy: { createdAt: 'asc' }, select: { action: true, actorId: true } })).toEqual([{ action: 'sampledge.suspended', actorId: 'master:m1' }, { action: 'sampledge.reactivated', actorId: 'master:m1' }]);

    // Deactivated here stays so. And a block for someone not linked yet counts when they come.
    await prisma.user.update({ where: { id: v.id }, data: { active: false } });
    await state('s-v', false, '2027-01-02T12:00:00.000Z');
    await state('s-v', true, '2027-01-02T13:00:00.000Z');
    expect((await signIn()).to).toContain('not active');
    await prisma.user.update({ where: { id: v.id }, data: { active: true } });
    expect(await state('s-later', false, '2027-01-02T10:00:00.000Z')).toEqual({ ok: true, accounts: 0 });
    person(acme.users.ADMIN.email, 's-later');
    expect((await signIn()).to).toContain('suspended');
    await call('POST', 'identity/state', { issuer: 'https://evil.test', sub: 's-v', active: false, at: '2027-01-02T14:00:00.000Z' }).expect(400);
    await call('POST', 'identity/find', { issuer: 'https://evil.test', sub: 's-v', email: null }).expect(400);
  });

  it('starts a trial that opens without choosing a password, and as before without a Sampledge account', async () => {
    const start = async (b: object) => trialStartResultSchema.parse((await call('POST', 'trial/start', { company: 'Trial Co', name: 'Tia', phone: null, country: 'IN', source: 'sampledge.com', ...b }).expect(200)).body);
    await call('GET', 'trial').expect(200); // makes the plans
    expect((await start({ id: 'trial-i001', email: 'tia@trial.test', answers: { website: 'https://trial.test' }, identity: { issuer: ISSUER, sub: 's-tia' } })).outcome).toBe('started');
    const mail = mails.filter((m) => m.to.includes('tia@trial.test'));
    expect(mail).toHaveLength(1);
    expect(mail[0]!.text).toContain('/api/v1/auth/company/start?login_hint=tia%40trial.test');
    expect(mail[0]!.text).not.toContain('set-password');
    person('tia@trial.test', 's-tia');
    const r = await signIn();
    expect(r.to).toBe(HOME);
    expect((await me(r.cookie)).body.organization.name).toBe('Trial Co');

    expect((await start({ id: 'trial-i002', email: 'pw@trial.test' })).outcome).toBe('started');
    expect(mails.find((m) => m.to.includes('pw@trial.test'))!.text).toContain('/set-password?token=');
    expect((await start({ id: 'trial-i003', email: 'x@trial.test', identity: { issuer: 'https://evil.test', sub: 's' } })).outcome).toBe('refused');
    expect((await start({ id: 'trial-i004', email: 'x@trial.test', identity: { issuer: ISSUER, sub: 's-later' } })).outcome).toBe('refused');
  });

  it('stops a sign-in that is under way when it is switched off', async () => {
    person(acme.users.VIEWER.email, 's-v');
    const b = await begin();
    expect((await save({ enabled: false })).outcome).toBe('applied');
    expect((await back(b)).headers.location).toContain('switched');
    expect((await http().get('/api/v1/auth/company/options')).body.buttons).toEqual([]);
  });
});
