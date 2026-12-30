import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { transformSync } from 'esbuild';

function load(authorizedRequest) {
  const code = transformSync(fs.readFileSync(new URL('../server/utils/authTransport.ts', import.meta.url), 'utf8'), { loader: 'ts', format: 'cjs' }).code;
  const module = { exports: {} };
  vm.runInNewContext(code, { module, exports: module.exports,
    require: () => ({ authorizedRequest }),
    createError: value => Object.assign(new Error(value.statusMessage), value),
  });
  return module.exports;
}

test('transport isolates users and forwards GET/POST/PUT/DELETE with existing payload and API key configuration', async () => {
  const calls = [];
  const { authenticatedClient } = load(async (event, operation) => operation({ accessToken: event.token }));
  const client = { request: async config => { calls.push(config); return { data: { ok: true } }; } };
  const alice = authenticatedClient({ token: 'alice-access' }, client);
  const bob = authenticatedClient({ token: 'bob-access' }, client);
  await Promise.all([alice.get('/data', { params: { code: 'A' }, headers: { 'x-api-key': 'existing-key' } }), bob.post('/write', { amount: 2 })]);
  await alice.put('/write/1', { amount: 3 });
  await bob.delete('/write/1');
  assert.deepEqual(calls.map(call => call.method), ['GET', 'POST', 'PUT', 'DELETE']);
  assert.deepEqual(calls.map(call => call.headers.Authorization), ['Bearer alice-access', 'Bearer bob-access', 'Bearer alice-access', 'Bearer bob-access']);
  assert.equal(calls[0].params.code, 'A');
  assert.equal(calls[0].headers['x-api-key'], 'existing-key');
  assert.equal(calls[2].data.amount, 3);
  assert.equal(client.defaults, undefined);
});

test('retry rebuilds multipart bodies instead of reusing a consumed stream', async () => {
  const calls = [];
  const { authenticatedClient } = load(async (_event, operation) => {
    try { return await operation({ accessToken: 'expired' }); }
    catch (error) { assert.equal(error.statusCode, 401); return operation({ accessToken: 'fresh' }); }
  });
  let builds = 0;
  const client = { request: async config => {
    calls.push(config);
    return { data: { ERROR_CODE: calls.length === 1 ? '401' : '00' } };
  } };
  await authenticatedClient({}, client).post('/upload', undefined, { replayBody: () => ({ data: { stream: ++builds }, headers: { 'content-type': 'multipart/form-data' } }) });
  assert.equal(builds, 2);
  assert.notEqual(calls[0].data, calls[1].data);
  assert.equal(calls[1].headers.Authorization, 'Bearer fresh');
  assert.equal(calls[1].headers['content-type'], 'multipart/form-data');
});
