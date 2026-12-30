// Run after npm run build: node --test test/projectCenterAuth.integration.mjs
// Uses only loopback mock services and synthetic credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

test('built Nitro server: login → automatic refresh → authenticated proxy → logout', { timeout: 30000 }, async t => {
  const calls = [];
  const user = { USER_NAME: 'TEST_USER', ROLE_ID: 'TEST_ROLE', ROLE_CODE: 'ADMIN', BR_CODE: 'TEST', EMP_ID: 7 };
  let deviceCode;
  const upstream = createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : {};
    calls.push({ path: req.url, body, headers: req.headers });
    assert.equal(req.headers['x-api-key'], 'test-only-key');
    const token = (access, refresh, expires) => ({ ACCESS_TOKEN: access, REFRESH_TOKEN: refresh, TOKEN_TYPE: 'Bearer', EXPIRES_IN: expires, SESSION_ID: 'test-session' });
    let result;
    if (req.url === '/api/auth/login') {
      assert.equal(body.project_id, 'PR_TEST');
      assert.equal(body.token, '1');
      assert.equal(body.device_code, undefined);
      deviceCode = body.device_code;
      result = { ERROR_CODE: '00', DATA: [{ ...user, ...token('access-initial', 'refresh-initial', 1) }] };
    } else if (req.url === '/api/auth/refresh') {
      assert.equal(body.device_code, deviceCode);
      assert.equal(body.refresh_token, 'refresh-initial');
      result = { ERROR_CODE: '00', DATA: [token('access-rotated', 'refresh-rotated', 1800)] };
    } else if (req.url === '/api/user') {
      assert.equal(req.headers.authorization, 'Bearer access-rotated');
      assert.deepEqual(body, user);
      result = { success: true };
    } else if (req.url === '/api/data/sum/dam?date=2026-01-01&dam=TEST') {
      assert.equal(req.headers.authorization, 'Bearer access-rotated');
      result = { ERROR_CODE: '00', DATA: [{ total: 42 }] };
    } else if (req.url.startsWith('/api/menu/role')) {
      assert.equal(new URL(req.url, 'http://test').searchParams.get('role_id'), 'TEST_ROLE');
      assert.equal(new URL(req.url, 'http://test').searchParams.get('project_id'), 'PR_TEST');
      assert.equal(req.headers.authorization, 'Bearer access-rotated');
      result = { ERROR_CODE: '00', DATA: [{ MENU_ID: 'TEST_MENU' }] };
    } else if (req.url === '/api/auth/logout') {
      assert.equal(req.headers.authorization, 'Bearer access-rotated');
      res.statusCode = 503;
      result = { ERROR_CODE: 'UNAVAILABLE' };
    } else { res.statusCode = 404; result = {}; }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(result));
  });
  upstream.listen(0, '127.0.0.1');
  await once(upstream, 'listening');
  t.after(() => { upstream.closeAllConnections(); upstream.close(); });
  const reserve = createServer(); reserve.listen(0, '127.0.0.1'); await once(reserve, 'listening');
  const port = reserve.address().port;
  await new Promise(resolve => reserve.close(resolve));
  const base = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, ['.output/server/index.mjs'], {
    cwd: new URL('..', import.meta.url), windowsHide: true,
    env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port), NITRO_HOST: '127.0.0.1', NITRO_PORT: String(port), NUXT_PROJECT_CENTER_PATH: `http://127.0.0.1:${upstream.address().port}`, NUXT_PROJECT_CENTER_API_KEY: 'test-only-key', NUXT_PROJECT_ID: 'PR_TEST', API_URL: `http://127.0.0.1:${upstream.address().port}`, KEY_HEADER: 'test-only-key', API_ENERGY: `http://127.0.0.1:${upstream.address().port}`, API_KEY: 'test-only-key', PROJECT_ID: 'PR_TEST', NUXT_AUTH_COOKIE_NAME: 'dashboard_test', NUXT_AUTH_SESSION_LIFETIME: '3600' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', data => { output += data; });
  child.stderr.on('data', data => { output += data; });
  t.after(async () => { if (child.exitCode == null) { child.kill(); await once(child, 'exit'); } });
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (child.exitCode != null) throw new Error(`Nitro exited: ${output}`);
    try { if ((await fetch(base + '/api/menu')).status === 401) { ready = true; break; } } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert.ok(ready, output);
  const post = (path, body, cookie, origin = base) => fetch(base + path, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin, ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  assert.equal((await post('/api/login', { username: 'u', password: 'test' }, undefined, 'https://untrusted.test')).status, 403);
  const login = await post('/api/login', { username: 'u', password: 'test' });
  assert.equal(login.status, 200);
  assert.deepEqual(await login.json(), { success: true, user });
  const setCookies = login.headers.getSetCookie();
  const sessionCookie = setCookies.find(value => value.startsWith('dashboard_test_session_v2='));
  assert.ok(sessionCookie);
  assert.match(sessionCookie, /HttpOnly/i);
  assert.match(sessionCookie, /SameSite=Lax/i);
  assert.ok(sessionCookie.length < 512);
  const cookie = sessionCookie.split(';')[0];
  const profiles = await Promise.all(Array.from({ length: 4 }, () => fetch(base + '/api/check-token', { headers: { Cookie: cookie } })));
  for (const profile of profiles) { assert.equal(profile.status, 200); assert.deepEqual(await profile.json(), { valid: true, data: user }); }
  assert.equal(calls.filter(call => call.path === '/api/auth/refresh').length, 1);
  const menu = await fetch(base + '/api/menu?roleId=SPOOFED', { headers: { Cookie: cookie } });
  assert.equal(menu.status, 200);
  assert.equal((await menu.json()).DATA[0].MENU_ID, 'TEST_MENU');
  const data = await fetch(base + '/api/data/sum?dateselect=2026-01-01&dam=TEST', { headers: { Cookie: cookie } });
  assert.equal(data.status, 200);
  assert.equal((await data.json()).DATA[0].total, 42);
  assert.match(data.headers.get('cache-control'), /no-store/);
  const cached = await fetch(base + '/api/data/sum?dateselect=2026-01-01&dam=TEST', { headers: { Cookie: cookie } });
  assert.equal(cached.status, 200);
  assert.equal((await cached.json()).DATA[0].total, 42);
  assert.equal(calls.filter(call => call.path.startsWith('/api/data/sum/dam')).length, 1);
  const secondLogin = await post('/api/login', { username: 'u', password: 'test' });
  assert.equal(secondLogin.status, 200);
  const secondCookie = secondLogin.headers.getSetCookie().find(value => value.startsWith('dashboard_test_session_v2=')).split(';')[0];
  assert.notEqual(secondCookie, cookie);
  const separate = await fetch(base + '/api/data/sum?dateselect=2026-01-01&dam=TEST', { headers: { Cookie: secondCookie } });
  assert.equal(separate.status, 200);
  assert.equal(calls.filter(call => call.path.startsWith('/api/data/sum/dam')).length, 2);
  await post('/api/logout', {}, secondCookie);


  assert.equal((await fetch(base + '/api/data/sum?dateselect=2026-01-01&dam=TEST')).status, 401);
  const logout = await post('/api/logout', {}, cookie);
  assert.equal(logout.status, 200);
  assert.equal((await logout.json()).remoteLogout, false);
  assert.match(logout.headers.getSetCookie().join(';'), /Max-Age=0/i);
  assert.equal((await (await fetch(base + '/api/check-token', { headers: { Cookie: cookie } })).json()).valid, false);
  assert.equal((await fetch(base + '/api/menu', { headers: { Cookie: cookie } })).status, 401);
  assert.equal((await post('/api/user', { userName: 'ADMIN' })).status, 401);
});
