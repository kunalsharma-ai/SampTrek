import { INestApplication } from '@nestjs/common';
import { createHash, generateKeyPairSync, sign } from 'crypto';
import request from 'supertest';
import { b64url } from '../../src/auth/oidc';
import { CompanyOidcService } from '../../src/company-sign-in/company-oidc';
import { companyLimiter } from '../../src/company-sign-in/company-sign-in';
import { LISTS, manifest, scopeOf } from '../../src/master/manifest';
import { oidcStatusSchema } from '../../src/master/oidc';
import { signRequest } from '../../src/master/signing';
import { PrismaClient } from '../../src/prisma/client';
import { registerLimiter } from '../../src/super-admin/super-admin.controller';
import { createApp, login, makeOrg, PASSWORD, resetDb } from './helpers';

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

describe('Company sign-in through the shared OpenID Connect server (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaClient;
  let owner: Awaited<ReturnType<typeof makeOrg>>;
  let acme: Awaited<ReturnType<typeof makeOrg>>;
  let key = rsa.privateKey;
  let claims: Claims = {};
  let nonce = '';
  let challenge = '';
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
    nonce = to.searchParams.get('nonce') ?? '';
    challenge = to.searchParams.get('code_challenge') ?? '';
    return { to, cookie: cookies(r), state: to.searchParams.get('state') ?? '' };
  };
  const back = (b: { cookie: string[]; state: string }, q = 'code=abc') => http().get(`/api/v1/auth/company/callback?state=${b.state}&${q}`).set('Cookie', b.cookie).expect(302);
  const person = (email: string, sub: string, o: Claims = {}) => { claims = { iss: ISSUER, aud: 'samptrek', sub, email, email_verified: true, name: 'Pat Person', ...o }; };
  const signIn = async (q?: string) => { const r = await back(await begin(q)); return { to: decodeURIComponent(r.headers.location!.replace(/\+/g, ' ')), cookie: cookies(r) }; };
  const session = (c: string[]) => c.some((x) => x.startsWith('projexa_session=') || x.startsWith('projexa_token='));
  const me = (c: string[]) => http().get('/api/v1/auth/me').set('Cookie', c);

  beforeAll(async () => {
    process.env.WEB_ORIGIN = 'http://web.samptrek.test';
    process.env.MASTER_CONSOLE_KEYS = `k=${master.publicKey.export({ type: 'spki', format: 'pem' }).toString().split('\n')[1]}`;
    ({ app, prisma } = await createApp());
    await resetDb(prisma);
    await Promise.all(['CompanyOidc', 'CompanyOidcStep', 'CompanyOidcEvent'].map((name) => prisma.$runCommandRaw({ delete: name, deletes: [{ q: {}, limit: 0 }] })));
    owner = await makeOrg(prisma, 'c-owner');
    acme = await makeOrg(prisma, 'c-acme');
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformOwner: true } });
    await prisma.user.update({ where: { id: owner.users.ADMIN.id }, data: { superAdmin: true, emailVerifiedAt: new Date() } });
    app.get(CompanyOidcService).http = async (url, init) => {
      const json = (code: number, body: unknown) => ({ status: code, json: async () => body });
      if (url === `${ISSUER}/.well-known/openid-configuration`) return json(200, { issuer: ISSUER, authorization_endpoint: `${ISSUER}/auth`, token_endpoint: `${ISSUER}/token`, jwks_uri: `${ISSUER}/keys` });
      if (url === `${ISSUER}/keys`) return json(200, { keys: [jwk] });
      if (url === `${ISSUER}/token`) {
        if (init!.headers!.Authorization !== `Basic ${Buffer.from(`samptrek:${SECRET}`).toString('base64')}`) return json(401, { error: 'invalid_client' });
        const b = new URLSearchParams(init!.body);
        if (b.get('code') !== 'abc' || createHash('sha256').update(b.get('code_verifier')!).digest('base64url') !== challenge) return json(400, { error: 'invalid_grant' });
        const now = Math.floor(Date.now() / 1000);
        return json(200, { id_token: idToken({ iat: now, exp: now + 300, nonce, ...claims }, key) });
      }
      return json(404, {});
    };
  });
  beforeEach(() => { companyLimiter.reset(); registerLimiter.reset(); key = rsa.privateKey; });
  afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; await app.close(); });

  it('is off until it is set up, and the secret never comes back', async () => {
    expect((await http().get('/api/v1/auth/company/buttons').expect(200)).body).toEqual([]);
    expect((await http().get('/api/v1/auth/company/start?button=google').expect(302)).headers.location).toContain('/login?sso_error=');
    const s = await status();
    expect(s).toMatchObject({ source: 'none', live: false, hasSecret: false, newAccounts: 'off' });
    expect(s.newAccountChoices.map((c) => c.value)).toEqual(['off']);
    expect(manifest()).toMatchObject({ oidc: { readScope: 'oidc.read', writeScope: 'oidc.write' } });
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
    expect((await http().get('/api/v1/auth/company/buttons').expect(200)).body).toEqual([{ id: 'google', name: 'Google' }]);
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
    expect(r.headers.location).toBe('http://web.samptrek.test/login/company');
    const c = cookies(r);
    const post = (path: string, data: object) => http().post(`/api/v1/auth/company/${path}`).set('Cookie', c).send(data);
    expect((await http().get('/api/v1/auth/company/step').set('Cookie', c)).body).toEqual({ kind: 'link', email: pm.email, several: false });
    await post('prove', { password: 'not it' }).expect(401);
    await post('register', { companyName: 'Sneaky', contactName: 'Sneaky' }).expect(401);
    const ok = await post('prove', { password: PASSWORD }).expect(200);
    expect((await me(cookies(ok)).expect(200)).body.email ?? pm.email).toBe(pm.email);
    await post('prove', { password: PASSWORD }).expect(401); // once

    // From now on by issuer and subject, also when the email at the provider changes. Another person with that email gets nothing for free.
    person('renamed@else.test', 's-pm');
    const again = await signIn();
    expect(again.to).toBe('http://web.samptrek.test/');
    await me(again.cookie).expect(200);
    expect(await prisma.ssoIdentity.count({ where: { provider: 'oidc', userId: pm.id } })).toBe(1);

    // Five wrong passwords end the step.
    person(acme.users.VIEWER.email, 's-v');
    const v = cookies(await back(await begin()));
    const tryIt = (password: string) => http().post('/api/v1/auth/company/prove').set('Cookie', v).send({ password });
    for (let i = 0; i < 6; i++) await tryIt('no').expect(401);
    await tryIt(PASSWORD).expect(401);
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
    expect((await back(b2)).headers.location).toBe('http://web.samptrek.test/');
    expect((await back(b2)).headers.location).toContain('sso_error'); // used
    const b3 = await begin();
    expect((await http().get(`/api/v1/auth/company/callback?state=${b3.state}&error=access_denied`).set('Cookie', b3.cookie)).headers.location).toContain('cancelled');
  });

  it('keeps every guard of the ordinary sign-in, and never opens a Super Admin', async () => {
    person(owner.users.ADMIN.email, 's-super');
    expect((await signIn()).to).toContain('its own password');
    expect(await prisma.ssoIdentity.count({ where: { userId: owner.users.ADMIN.id } })).toBe(0);

    const v = acme.users.VIEWER;
    person(v.email, 's-v');
    await prisma.organization.update({ where: { id: acme.org.id }, data: { ssoConfig: { providers: { google: true }, domains: ['x.test'], ssoOnly: true } } });
    expect((await signIn()).to).toContain('its own Google, Microsoft or Zoho');
    await prisma.organization.update({ where: { id: acme.org.id }, data: { ssoConfig: {}, status: 'SUSPENDED' } });
    expect((await signIn()).to).toContain('sso_error');
    await prisma.organization.update({ where: { id: acme.org.id }, data: { status: 'ACTIVE' } });
    await prisma.user.update({ where: { id: v.id }, data: { active: false } });
    expect((await signIn()).to).toContain('not active');
    await prisma.user.update({ where: { id: v.id }, data: { active: true, mfaEnabledAt: new Date(), mfaSecret: 'x' } });
    const r = await signIn();
    expect(r.to).toBe('http://web.samptrek.test/login?step=code');
    await me(r.cookie).expect(401);
    await prisma.user.update({ where: { id: v.id }, data: { mfaEnabledAt: null, mfaSecret: null } });
    await login(app, v.email); // the password still works
  });

  it('creates nothing when new accounts are off, and one registration when they are open', async () => {
    person('new@fresh.test', 's-new');
    expect((await signIn()).to).toContain('There is no SampTrek account for new@fresh.test');
    expect(await prisma.user.count({ where: { email: 'new@fresh.test' } })).toBe(0);

    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformSettings: { registrationOpen: true } } });
    expect((await save({ newAccounts: 'create' })).fields).toHaveProperty('newAccounts');
    expect((await save({ newAccounts: 'approval' })).outcome).toBe('applied');
    const one = cookies(await back(await begin()));
    const two = cookies(await back(await begin()));
    expect(await prisma.user.count({ where: { email: 'new@fresh.test' } })).toBe(0); // arriving alone makes nothing
    expect((await http().get('/api/v1/auth/company/step').set('Cookie', one)).body).toMatchObject({ kind: 'register', email: 'new@fresh.test', name: 'Pat Person' });
    const reg = (c: string[]) => http().post('/api/v1/auth/company/register').set('Cookie', c).send({ companyName: 'Fresh Research', contactName: 'Pat' });
    const sent = await Promise.all([reg(one), reg(two)]);
    expect(sent.map((r) => r.status).sort()).toEqual([200, 401]);
    expect(sent.find((r) => r.status === 200)!.body).toEqual({ waiting: true });
    const orgs = await prisma.organization.findMany({ where: { name: 'Fresh Research' }, include: { users: true } });
    expect(orgs).toHaveLength(1);
    expect(orgs[0]).toMatchObject({ status: 'PENDING', users: [{ email: 'new@fresh.test', active: false, role: 'ADMIN' }] });
    expect((await signIn()).to).toContain('waiting for approval');

    // Approved: the same button signs in, without choosing a password first.
    await prisma.organization.update({ where: { id: orgs[0]!.id }, data: { status: 'ACTIVE' } });
    await prisma.user.updateMany({ where: { organizationId: orgs[0]!.id }, data: { active: true } });
    expect((await signIn()).to).toBe('http://web.samptrek.test/');
    expect((await status()).recent.map((e) => e.result)).toEqual(expect.arrayContaining(['signed-in', 'approval-requested', 'refused']));

    // Registration closes: nothing new here either.
    person('late@fresh.test', 's-late');
    const late = cookies(await back(await begin()));
    await prisma.organization.update({ where: { id: owner.org.id }, data: { platformSettings: { registrationOpen: false } } });
    await reg(late).expect(401);
    expect((await status()).newAccounts).toBe('off');
  });

  it('stops a sign-in that is under way when it is switched off', async () => {
    person(acme.users.VIEWER.email, 's-v');
    const b = await begin();
    expect((await save({ enabled: false })).outcome).toBe('applied');
    expect((await back(b)).headers.location).toContain('switched');
    expect((await http().get('/api/v1/auth/company/buttons')).body).toEqual([]);
  });
});
