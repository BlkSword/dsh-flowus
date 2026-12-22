/**
 * Tests for the composer scope routes: method guard, trust fence, query/body
 * parsing and the snapshot envelope.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SCOPE_API_ROUTES, createScopeRoutes } from '../lib/scope-api.js';

function exchange(method, { url = '/flowus/api/scope', body, peer } = {}) {
  const chunks = [];
  const res = {
    statusCode: undefined,
    headers: {},
    setHeader(name, value) { this.headers[String(name).toLowerCase()] = value; },
    end(body) { if (body !== undefined) chunks.push(String(body)); },
  };
  const req = {
    method,
    url,
    resume() {},
    async *[Symbol.asyncIterator]() {
      if (body !== undefined) yield Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    },
  };
  return { req, res, peer, body: () => (chunks.length === 0 ? undefined : JSON.parse(chunks.join(''))) };
}

function build(overrides = {}) {
  const calls = [];
  const controller = {
    scope: async (input) => { calls.push(['scope', input]); return { sessionId: input.sessionId, selected: [], available: [] }; },
    setScope: async (input) => { calls.push(['setScope', input]); return { sessionId: input.sessionId, selected: input.pages }; },
    clearScope: async (input) => { calls.push(['clearScope', input]); return { sessionId: input.sessionId, selected: [] }; },
    ...overrides,
  };
  return { calls, routes: createScopeRoutes({ controller, guard: () => undefined, log: () => {} }) };
}

test('scope routes declare the same auth fence and exact paths', () => {
  const { routes } = build();
  assert.equal(routes.length, SCOPE_API_ROUTES.length);
  assert.equal(new Set(SCOPE_API_ROUTES.map((route) => `${route.path} ${route.method}`)).size, SCOPE_API_ROUTES.length);
  assert.equal(new Set(routes.map((route) => `${route.kind} ${route.path}`)).size, routes.length, 'DSH WebServer rejects duplicate (kind, path)');
  for (const [index, route] of routes.entries()) {
    assert.equal(route.kind, 'exact');
    assert.equal(route.auth, 'required');
    assert.equal(route.path, SCOPE_API_ROUTES[index].path);
    assert.equal(typeof route.handler, 'function');
  }
});

test('GET scope passes the session id and available flag', async () => {
  const { routes, calls } = build();
  const { req, res, body } = exchange('GET', { url: '/flowus/api/scope?sessionId=s1&available=1' });
  await routes[0].handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(calls[0], ['scope', { sessionId: 's1', includeAvailable: true }]);
  assert.deepEqual(body(), { ok: true, snapshot: { sessionId: 's1', selected: [], available: [] } });
  const light = exchange('GET', { url: '/flowus/api/scope?sessionId=s1' });
  await routes[0].handler(light.req, light.res);
  assert.deepEqual(calls[1], ['scope', { sessionId: 's1', includeAvailable: false }]);
});

test('POST scope updates and clears one session selection', async () => {
  const { routes, calls } = build();
  const set = exchange('POST', { url: '/flowus/api/scope/set', body: { sessionId: 's1', pages: [{ id: 'p-1', title: 'Page' }] } });
  await routes[1].handler(set.req, set.res);
  assert.equal(set.res.statusCode, 200);
  assert.deepEqual(calls[0], ['setScope', { sessionId: 's1', pages: [{ id: 'p-1', title: 'Page' }] }]);
  assert.deepEqual(set.body(), { ok: true, snapshot: { sessionId: 's1', selected: [{ id: 'p-1', title: 'Page' }] } });
  const clear = exchange('POST', { url: '/flowus/api/scope/clear', body: { sessionId: 's1' } });
  await routes[2].handler(clear.req, clear.res);
  assert.deepEqual(calls[1], ['clearScope', { sessionId: 's1' }]);
  assert.deepEqual(clear.body(), { ok: true, snapshot: { sessionId: 's1', selected: [] } });
});

test('scope routes reject missing session ids, wrong methods and the wrong peer', async () => {
  const { routes, calls } = build();
  const missing = exchange('GET', { url: '/flowus/api/scope' });
  await routes[0].handler(missing.req, missing.res);
  assert.equal(missing.res.statusCode, 400);
  assert.deepEqual(missing.body(), { ok: false, error: 'sessionId is required' });
  const wrong = exchange('POST', { url: '/flowus/api/scope/set', body: { sessionId: 's1' } });
  await routes[0].handler(wrong.req, wrong.res);
  assert.equal(wrong.res.statusCode, 405);
  assert.equal(wrong.res.headers.allow, 'GET');
  const guarded = createScopeRoutes({ controller: { scope: async () => ({}) }, guard: () => 403, log: () => {} });
  const denied = exchange('GET', { url: '/flowus/api/scope?sessionId=s1' });
  await guarded[0].handler(denied.req, denied.res, { principal: { kind: 'guest' } });
  assert.equal(denied.res.statusCode, 403);
  assert.equal(calls.length, 0);
});

test('scope route failures reach the client as an error envelope', async () => {
  const { routes } = build({ setScope: async () => { throw new Error('scope store is read-only'); } });
  const { req, res, body } = exchange('POST', { url: '/flowus/api/scope/set', body: { sessionId: 's1', pages: [] } });
  await routes[1].handler(req, res);
  assert.equal(res.statusCode, 200);
  assert.deepEqual(body(), { ok: false, error: 'scope store is read-only' });
  const bad = exchange('POST', { url: '/flowus/api/scope/set', body: '{not json' });
  await routes[1].handler(bad.req, bad.res);
  assert.equal(bad.body().ok, false);
});