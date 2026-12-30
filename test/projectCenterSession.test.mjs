import test from 'node:test';
import assert from 'node:assert/strict';
import { createSessionService } from '../server/utils/projectCenterSession.mjs';

const profile = { USER_NAME: 'TEST_USER', ROLE_ID: 'RL_TEST', ROLE_CODE: 'ADMIN', EMP_ID: 7, BR_CODE: 'TEST' };
const response = (overrides = {}) => ({ ERROR_CODE: '00', DATA: [{ ACCESS_TOKEN: 'access-1', REFRESH_TOKEN: 'refresh-1', TOKEN_TYPE: 'Bearer', EXPIRES_IN: 1800, SESSION_ID: 'upstream-session', ...overrides }] });
function setup(request, options = {}) {
  let now = 100000;
  const records = new Map();
  const calls = [];
  const storage = { getKeys: async () => [...records.keys()], getItem: async key => structuredClone(records.get(key) ?? null), setItem: async (key, value) => { records.set(key, structuredClone(value)); }, removeItem: async key => { records.delete(key); } };
  const service = createSessionService({ storage, now: () => now, lifetime: options.lifetime ?? 86400, projectId: 'PR_TEST', request: async (path, options) => { calls.push({ path, ...options }); return request ? request(path, options) : response(path.endsWith('/login') ? profile : { ACCESS_TOKEN: 'access-2', REFRESH_TOKEN: 'refresh-2' }); } });
  return { service, calls, records, advance: value => { now += value; } };
}

test('web login uses new contract without device binding and stores credentials only server-side', async () => {
  const { service, calls } = setup();
  const login = await service.login({ userName: 'TEST_USER', password: 'test-only', device_name: 'test', os: 'test' });
  assert.match(login.id, /^[a-f0-9]{64}$/);
  assert.deepEqual(login.user, profile);
  assert.equal(login.user.ACCESS_TOKEN, undefined);
  assert.equal(calls[0].path, '/api/auth/login');
  assert.equal(calls[0].body.token, '1');
  assert.equal(calls[0].body.project_id, 'PR_TEST');
  const session = await service.get(login.id);
  assert.equal(session.accessToken, 'access-1');
  assert.equal(session.deviceCode, undefined);
  assert.equal(session.password, undefined);
});

test('business login errors are preserved; malformed success is rejected', async () => {
  const denied = setup(async () => ({ ERROR_CODE: 'INVALID', ERROR_DESC: 'Invalid credentials', DATA: [] }));
  assert.equal((await denied.service.login({ userName: 'u', password: 'p' })).error.ERROR_CODE, 'INVALID');
  const invalid = setup(async () => response({ ...profile, REFRESH_TOKEN: '', EXPIRES_IN: -1 }));
  await assert.rejects(invalid.service.login({ userName: 'u', password: 'p' }), { statusCode: 502 });
});

test('expiry triggers one refresh for concurrent callers and preserves profile with rotated tokens', async () => {
  const { service, calls, advance } = setup();
  const { id } = await service.login({ userName: 'u', password: 'p' });
  advance(1800000);
  const sessions = await Promise.all([service.get(id), service.get(id), service.get(id)]);
  assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, 1);
  assert.deepEqual(sessions[0].user, profile);
  assert.equal(sessions[0].accessToken, 'access-2');
  assert.equal(sessions[0].refreshToken, 'refresh-2');
  assert.equal(calls[1].body.device_code, sessions[0].deviceCode);
  assert.equal(calls[1].body.refresh_token, 'refresh-1');
});

test('missing, invalid and expired opaque sessions fail closed', async () => {
  const { service, advance } = setup();
  assert.equal(await service.get('legacy-encrypted-cookie'), null);
  const { id } = await service.login({ userName: 'u', password: 'p' });
  advance(86400001);
  assert.equal(await service.get(id), null);
});

test('revoked refresh removes session; transient upstream errors preserve it', async () => {
  let failure;
  const { service, records } = setup(async path => {
    if (path.endsWith('/login')) return response(profile);
    throw failure;
  });
  const { id } = await service.login({ userName: 'u', password: 'p' });
  failure = Object.assign(new Error('unavailable'), { statusCode: 503 });
  await assert.rejects(service.refresh(id), { statusCode: 502 });
  assert.equal(records.size, 1);
  failure = Object.assign(new Error('unauthorized'), { statusCode: 401 });
  await assert.rejects(service.refresh(id), { statusCode: 401 });
  assert.equal(records.size, 0);
});

test('a refresh response cannot switch session identity', async () => {
  const { service, records } = setup(async path => response(path.endsWith('/login') ? profile : { SESSION_ID: 'another-session' }));
  const { id } = await service.login({ userName: 'u', password: 'p' });
  await assert.rejects(service.refresh(id), { statusCode: 401 });
  assert.equal(records.size, 0);
});

test('logout clears local session even if upstream fails and refresh cannot resurrect it', async () => {
  let finishRefresh;
  const { service, records, calls } = setup(async path => {
    if (path.endsWith('/login')) return response(profile);
    if (path.endsWith('/refresh')) return new Promise(resolve => { finishRefresh = resolve; });
    throw new Error('offline');
  });
  const { id } = await service.login({ userName: 'u', password: 'p' });
  const refreshing = service.refresh(id);
  while (!finishRefresh) await new Promise(resolve => setImmediate(resolve));
  const result = await service.logout(id);
  assert.equal(result.remoteLogout, false);
  assert.equal(calls.at(-1).headers.Authorization, 'Bearer access-1');
  finishRefresh(response({ ACCESS_TOKEN: 'access-2', REFRESH_TOKEN: 'refresh-2' }));
  await assert.rejects(refreshing, { statusCode: 401 });
  assert.equal(records.size, 0);
});

test('authenticated request refreshes on 401 and retries only once', async () => {
  const { service } = setup();
  const { id } = await service.login({ userName: 'u', password: 'p' });
  const headers = [];
  const result = await service.authorized(id, async session => {
    headers.push(session.accessToken);
    if (headers.length === 1) throw Object.assign(new Error('expired'), { statusCode: 401 });
    return 'ok';
  });
  assert.equal(result, 'ok');
  assert.deepEqual(headers, ['access-1', 'access-2']);
  let attempts = 0;
  await assert.rejects(service.authorized(id, async () => { attempts++; throw Object.assign(new Error('denied'), { statusCode: 401 }); }), { statusCode: 403 });
  assert.equal(attempts, 2);
  assert.ok(await service.get(id));
});

test('HTTP 200 body code 401 refreshes and retries once; 403/503 never refresh', async () => {
  const { service, calls } = setup();
  const { id } = await service.login({ userName: 'u', password: 'p' });
  let attempts = 0;
  const result = await service.authorized(id, async () => ++attempts === 1 ? { ERROR_CODE: '401', ERROR_DESC: 'Token expired' } : { ERROR_CODE: '00', DATA: [] });
  assert.equal(result.ERROR_CODE, '00');
  assert.equal(attempts, 2);
  for (const code of ['403', '503', '99', '11-DB']) {
    assert.equal((await service.authorized(id, async () => ({ ERROR_CODE: code }))).ERROR_CODE, code);
  }
  assert.equal(calls.filter(c => c.path.endsWith('/refresh')).length, 1);
  assert.ok(await service.get(id));
});

test('refresh codes 03/04/05 revoke; 01/06/99/11-DB/503 preserve session', async () => {
  for (const code of ['03', '04', '05', '01', '06', '99', '11-DB', '503']) {
    const { service, records } = setup(async path => path.endsWith('/login') ? response(profile) : { ERROR_CODE: code, ERROR_DESC: 'Test error', DATA: [] });
    const { id } = await service.login({ userName: 'u', password: 'p' });
    await assert.rejects(service.refresh(id), err => {
      assert.equal(err.authCode, code);
      assert.equal(err.statusCode, ['03', '04', '05'].includes(code) ? 401 : 503);
      return true;
    });
    assert.equal(records.size, ['03', '04', '05'].includes(code) ? 0 : 1);
  }
});

test('06 uses the session already rotated by another caller and never reuses an old token', async () => {
  let ctx;
  ctx = setup(async path => {
    if (path.endsWith('/login')) return response(profile);
    const [key, session] = [...ctx.records.entries()][0];
    ctx.records.set(key, { ...session, accessToken: 'published-access', refreshToken: 'published-refresh', expiresAt: 9999999 });
    return { ERROR_CODE: '06', DATA: [] };
  });
  const { id } = await ctx.service.login({ userName: 'u', password: 'p' });
  assert.equal((await ctx.service.refresh(id)).accessToken, 'published-access');
  const blocked = setup(async path => path.endsWith('/login') ? response(profile) : { ERROR_CODE: '06', DATA: [] });
  const login = await blocked.service.login({ userName: 'u', password: 'p' });
  await assert.rejects(blocked.service.refresh(login.id), { authCode: '06' });
  await assert.rejects(blocked.service.refresh(login.id), { authCode: '06' });
  assert.equal(blocked.calls.filter(c => c.path.endsWith('/refresh')).length, 1);
});

test('web login omits device binding and uses manual push_token naming only when supplied', async () => {
  const { service, calls } = setup();
  await service.login({ userName: 'u', password: 'p', push_token: 'test-push' });
  assert.equal(calls[0].body.device_code, undefined);
  assert.equal(calls[0].body.fcm_token, undefined);
  assert.equal(calls[0].body.push_token, 'test-push');
});

test('API key failures and upstream forbidden responses do not rotate or revoke tokens', async () => {
  const { service, calls } = setup();
  const { id } = await service.login({ userName: 'u', password: 'p' });
  await assert.rejects(service.authorized(id, async () => { throw Object.assign(new Error('Invalid key'), { statusCode: 401, data: { ERROR_CODE: '01-AKEY' } }); }), { statusCode: 503 });
  assert.equal(calls.length, 1);
  assert.ok(await service.get(id));
});

test('refresh idle expiry is 30 days and successful rotation never extends the absolute 180-day limit', async () => {
  const idle = setup(undefined, { lifetime: 15552000 });
  const old = await idle.service.login({ userName: 'u', password: 'p' });
  idle.advance(31 * 86400000);
  assert.equal(await idle.service.get(old.id), null);
  const active = setup(undefined, { lifetime: 15552000 });
  const login = await active.service.login({ userName: 'u', password: 'p' });
  const deadline = (await active.service.get(login.id)).sessionExpiresAt;
  for (let i = 0; i < 6; i++) {
    active.advance(29 * 86400000);
    assert.equal((await active.service.get(login.id)).sessionExpiresAt, deadline);
  }
  active.advance(7 * 86400000);
  assert.equal(await active.service.get(login.id), null);
});

test('expired abandoned records are swept on subsequent login even with a memory storage driver', async () => {
  const { service, records, advance } = setup();
  await service.login({ userName: 'u', password: 'p' });
  advance(86400001);
  await service.login({ userName: 'u', password: 'p' });
  assert.equal(records.size, 1);
});

const jwt = claims => `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.test-signature`;
test('refresh rejects changed identity or permissions rather than keeping stale profile role IDs', async () => {
  let subject = 'TEST_USER';
  let role = 'ADMIN';
  const { service } = setup(async path => response(path.endsWith('/login') ? profile : { ACCESS_TOKEN: jwt({ sub: subject, roles: { PR_TEST: role }, br_code: 'TEST' }) }));
  let { id } = await service.login({ userName: 'u', password: 'p' });
  assert.equal((await service.refresh(id)).user.ROLE_CODE, 'ADMIN');
  subject = 'ANOTHER_USER';
  await assert.rejects(service.refresh(id), { statusCode: 401 });
  assert.equal(await service.get(id), null);
  subject = 'TEST_USER';
  ({ id } = await service.login({ userName: 'u', password: 'p' }));
  role = 'GENERAL';
  await assert.rejects(service.refresh(id), { statusCode: 401 });
});
