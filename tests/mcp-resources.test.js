import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  boundPromptText,
  boundResourceContents,
  createResourceProvider,
  formatPromptList,
  formatPromptResult,
} from '../lib/mcp-resources.js';

/** A fake session carrying the methods the provider calls. */
function fakeSession(overrides = {}) {
  const calls = [];
  return {
    calls,
    capabilities: { tools: true, resources: true, prompts: true },
    async listResources(options) {
      calls.push(['listResources', options]);
      return { resources: [{ uri: 'flowus://server/overview', name: 'Overview', mimeType: 'application/json' }] };
    },
    async listResourceTemplates(options) {
      calls.push(['listResourceTemplates', options]);
      return { resourceTemplates: [{ uriTemplate: 'openapi://operations/{operationId}', name: 'Operation' }] };
    },
    async readResource(uri, options) {
      calls.push(['readResource', uri, options]);
      return { contents: [{ uri, mimeType: 'application/json', text: '{"ok":true}' }] };
    },
    ...overrides,
  };
}

/** Provider wired to one fake session; returns both for assertions. */
function providerFor(session, options = {}) {
  return { session, provider: createResourceProvider({ getSession: () => session, log: () => {}, ...options }) };
}

test('resources/list forwards the cursor and passes the cancellation signal', async () => {
  const { session, provider } = providerFor(fakeSession());
  const signal = new AbortController().signal;
  const result = await provider.request({ method: 'resources/list', cursor: 'page-2' }, { signal });
  assert.deepEqual(result.resources.map((r) => r.uri), ['flowus://server/overview']);
  assert.deepEqual(session.calls[0], ['listResources', { cursor: 'page-2', signal }]);

  await provider.request({ method: 'resources/list' }, {});
  assert.deepEqual(session.calls[1], ['listResources', { signal: undefined }]);
});

test('templates/list forwards the cursor and returns the templates', async () => {
  const { session, provider } = providerFor(fakeSession());
  const result = await provider.request({ method: 'resources/templates/list' }, {});
  assert.deepEqual(result.resourceTemplates.map((t) => t.uriTemplate), ['openapi://operations/{operationId}']);
  assert.deepEqual(session.calls[0], ['listResourceTemplates', { signal: undefined }]);
});

test('resources/read forwards the uri and bounds the text payload', async () => {
  const big = 'x'.repeat(1000);
  const session = fakeSession({
    async readResource(uri) {
      return { contents: [{ uri, mimeType: 'text/plain', text: big }, { uri: 'flowus://blob', mimeType: 'application/json', blob: 'AAA' }] };
    },
  });
  const logs = [];
  const provider = createResourceProvider({ getSession: () => session, maxChars: 100, log: (m) => logs.push(m) });
  const result = await provider.request({ method: 'resources/read', uri: 'openapi://schemas' }, {});
  assert.equal(result.contents.length, 2);
  assert.match(result.contents[0].text, /characters omitted/u);
  assert.ok(result.contents[0].text.length < big.length);
  assert.equal(result.contents[1].blob, 'AAA', 'binary entries pass through untouched');
  assert.match(logs[0], /openapi:\/\/schemas/u);
});

test('a non-positive maxChars leaves the resource text untouched', async () => {
  const big = 'y'.repeat(5000);
  const session = fakeSession({ async readResource(uri) { return { contents: [{ uri, text: big }] }; } });
  const provider = createResourceProvider({ getSession: () => session, maxChars: 0 });
  const result = await provider.request({ method: 'resources/read', uri: 'x://y' }, {});
  assert.equal(result.contents[0].text, big);
});

test('an unadvertised resources capability answers an empty page without calling the session', async () => {
  const session = fakeSession({ capabilities: { tools: true, resources: false, prompts: false } });
  const { provider } = providerFor(session);
  assert.deepEqual(await provider.request({ method: 'resources/list' }, {}), { resources: [] });
  assert.deepEqual(await provider.request({ method: 'resources/templates/list' }, {}), { resourceTemplates: [] });
  assert.equal(session.calls.length, 0);
});

test('read without a uri is refused before any session call', async () => {
  const { session, provider } = providerFor(fakeSession());
  await assert.rejects(() => provider.request({ method: 'resources/read', uri: '  ' }, {}), /non-empty uri/u);
  assert.equal(session.calls.length, 0);
});

test('a disconnected plugin reports a reconnection instruction instead of calling anything', async () => {
  const provider = createResourceProvider({ getSession: () => undefined, log: () => {} });
  await assert.rejects(() => provider.request({ method: 'resources/list' }, {}), /not connected.*\/flowus login/u);
});

test('a session failure is surfaced as a short sanitized sentence', async () => {
  const session = fakeSession({ async readResource() { throw new Error('<html>503 Service Temporarily Unavailable</html>'); } });
  const { provider } = providerFor(session);
  await assert.rejects(
    () => provider.request({ method: 'resources/read', uri: 'x://y' }, {}),
    (error) => error instanceof Error && !/[<>]/u.test(error.message) && error.message.length <= 220,
  );
});

test('an authorization failure keeps its login hint', async () => {
  const session = fakeSession({ async listResources() { throw new Error('FlowUs authorization is missing or expired. Run /flowus login to authorize in the browser.'); } });
  const { provider } = providerFor(session);
  await assert.rejects(() => provider.request({ method: 'resources/list' }, {}), /\/flowus login/u);
});

test('an unknown resource operation rejects clearly', async () => {
  const { provider } = providerFor(fakeSession());
  await assert.rejects(() => provider.request({ method: 'resources/subscribe' }, {}), /unsupported MCP resource operation/u);
});

test('boundResourceContents handles malformed and empty results', () => {
  assert.deepEqual(boundResourceContents(undefined, 100), { contents: [] });
  assert.deepEqual(boundResourceContents({}, 100), { contents: [] });
  assert.deepEqual(boundResourceContents({ contents: 'nope' }, 100), { contents: [] });
  const kept = boundResourceContents({ contents: [{ uri: 'a', text: 'short' }] }, 100);
  assert.equal(kept.contents[0].text, 'short');
});

test('boundResourceContents spends the budget across several text entries', () => {
  const result = boundResourceContents(
    { contents: [{ uri: 'a', text: 'a'.repeat(80) }, { uri: 'b', text: 'b'.repeat(80) }, { uri: 'c', text: 'c'.repeat(80) }] },
    100,
  );
  const omitted = result.contents[2].text;
  assert.match(omitted, /FlowUs resource text omitted/u);
});

test('formatPromptList renders names, descriptions and argument hints', () => {
  const text = formatPromptList({
    prompts: [
      { name: 'flowus-api-overview', description: 'Agent 工具与底层 API 总览' },
      { name: 'flowus-operation-guide', description: '某工具的调用指导', arguments: [{ name: 'toolName', required: true }] },
    ],
  });
  assert.match(text, /FlowUs prompts（2）/u);
  assert.match(text, /flowus-api-overview — Agent 工具与底层 API 总览/u);
  assert.match(text, /flowus-operation-guide — .* \[args: toolName\*\]/u);
  assert.match(text, /\/flowus prompt <name>/u);
  assert.match(formatPromptList({ prompts: [] }), /没有公布任何 prompt/u);
  assert.match(formatPromptList({}), /没有公布任何 prompt/u);
});

test('formatPromptResult labels the text as server data and renders both roles', () => {
  const text = formatPromptResult('flowus-operation-guide', {
    description: 'guide for a tool',
    messages: [
      { role: 'user', content: { type: 'text', text: '{"mode":"guide"}' } },
      { role: 'assistant', content: [{ type: 'text', text: 'first' }, { type: 'text', text: 'second' }] },
    ],
  });
  assert.match(text, /FlowUs prompt "flowus-operation-guide" — 2 message\(s\) of server-provided text/u);
  assert.match(text, /Description: guide for a tool/u);
  assert.match(text, /\[1\] user:\n\{"mode":"guide"\}/u);
  assert.match(text, /\[2\] assistant:\nfirst\nsecond/u);

  const resourceMessage = formatPromptResult('p', {
    messages: [{ role: 'user', content: { type: 'resource', resource: { uri: 'x://y', text: 'body' } } }],
  });
  assert.match(resourceMessage, /\[resource x:\/\/y\]\nbody/u);

  const imageMessage = formatPromptResult('p', { messages: [{ role: 'user', content: { type: 'image', mimeType: 'image/png' } }] });
  assert.match(imageMessage, /\[image content: image\/png\]/u);

  assert.match(formatPromptResult('p', { messages: [] }), /returned no messages/u);
  assert.match(formatPromptResult('p', null), /returned no messages/u);
});

test('boundPromptText caps a long prompt while keeping both ends', () => {
  const text = boundPromptText('start-' + 'm'.repeat(500) + '-end', 60);
  assert.ok(text.length < 500);
  assert.match(text, /characters omitted/u);
  assert.equal(boundPromptText('short', 60), 'short');
});
