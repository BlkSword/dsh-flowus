import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assertSupportedJsonSchema, parameterSchemaSpecToJsonSchema, validateJsonSchemaValue, valueSchemaSpecToJsonSchema } from '@deepseek-ai/dsh-tools';
import {
  CALL_RESULT_OUTPUT_SCHEMA,
  buildFlowusToolDefinitions,
  buildParameterSpec,
  buildPresentationMeta,
  convertJsonSchemaToValueSpec,
  describeTool,
  humanToolLabel,
  presentCallTitle,
  renderCallResult,
  toolCallKind,
} from '../lib/tool-bridge.js';

test('the output contract compiles to a schema the harness enforces', () => {
  const compiled = valueSchemaSpecToJsonSchema(CALL_RESULT_OUTPUT_SCHEMA);
  assertSupportedJsonSchema(compiled);
  assert.equal(compiled.type, 'object');
  assert.equal(compiled.additionalProperties, false);
  assert.deepEqual(
    validateJsonSchemaValue(compiled, { text: 'hi', blocks: [{ type: 'text', text: 'hi' }], isError: false }),
    [],
  );
  assert.deepEqual(
    validateJsonSchemaValue(compiled, { text: 'hi', blocks: [], structuredContent: { a: 1 }, isError: false }),
    [],
  );
  assert.ok(validateJsonSchemaValue(compiled, { text: 'hi', blocks: [] }).length > 0, 'isError is required by the value shape');
  assert.ok(validateJsonSchemaValue(compiled, { text: 'hi', blocks: [], isError: false, extra: 1 }).length > 0, 'closed object');
});

test('a converted MCP input schema compiles as the harness parameter schema', () => {
  const compiled = parameterSchemaSpecToJsonSchema(
    buildParameterSpec({
      type: 'object',
      properties: {
        query: { type: 'string', description: 'search text' },
        limit: { type: 'integer' },
        tags: { type: 'array', items: { type: 'string' } },
        filter: { type: 'object', properties: { parent: { type: 'string' } }, required: ['parent'], additionalProperties: false },
      },
      required: ['query'],
    }),
  );
  assertSupportedJsonSchema(compiled);
  assert.deepEqual(compiled.required, ['query']);
  assert.equal(compiled.properties.filter.additionalProperties, false);
  assert.deepEqual(compiled.properties.tags.items, { type: 'string' });
});

test('scalar schemas lower with their annotations', () => {
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'string', description: 'a page title' }), {
    type: 'string',
    description: 'a page title',
  });
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'integer' }), { type: 'integer' });
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'boolean', default: false }), { type: 'boolean', default: false });
});

test('scalar enums survive; a mismatched enum degrades to the plain type', () => {
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'string', enum: ['a', 'b'] }), { type: 'string', enum: ['a', 'b'] });
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'string', enum: ['a', 1] }), { type: 'string' });
});

test('const lowers with the right primitive type', () => {
  assert.deepEqual(convertJsonSchemaToValueSpec({ const: 'page' }), { type: 'string', const: 'page' });
  assert.deepEqual(convertJsonSchemaToValueSpec({ const: 7 }), { type: 'integer', const: 7 });
  assert.deepEqual(convertJsonSchemaToValueSpec({ const: 1.5 }), { type: 'number', const: 1.5 });
});

test('objects carry requiredness per property and keep openness', () => {
  const converted = convertJsonSchemaToValueSpec({
    type: 'object',
    properties: { id: { type: 'string' }, limit: { type: 'integer' } },
    required: ['id'],
    additionalProperties: false,
  });
  assert.deepEqual(converted, {
    type: 'object',
    properties: { id: { type: 'string', required: true }, limit: { type: 'integer' } },
    additionalProperties: false,
  });
});

test('arrays nest their item schema', () => {
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'array', items: { type: 'string' } }), {
    type: 'array',
    items: { type: 'string' },
  });
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'array' }), { type: 'array' });
});

test('oneOf becomes the DSL union; a single branch is unwrapped', () => {
  assert.deepEqual(convertJsonSchemaToValueSpec({ oneOf: [{ type: 'string' }, { type: 'integer' }] }), {
    type: 'oneOf',
    oneOf: [{ type: 'string' }, { type: 'integer' }],
  });
  assert.deepEqual(convertJsonSchemaToValueSpec({ oneOf: [{ type: 'string' }] }), { type: 'string' });
});

test('an object without an explicit type is still an object', () => {
  assert.deepEqual(convertJsonSchemaToValueSpec({ properties: { a: { type: 'string' } } }), {
    type: 'object',
    properties: { a: { type: 'string' } },
    additionalProperties: true,
  });
});

test('unsupported vocabulary degrades to unconstrained JSON instead of failing', () => {
  for (const schema of [{ $ref: '#/definitions/x' }, { type: 'weird' }, undefined, 'nope', 42]) {
    assert.deepEqual(convertJsonSchemaToValueSpec(schema), { type: 'json' }, JSON.stringify(schema));
  }
});

test('a declared type wins over keywords the DSL cannot express', () => {
  // `allOf` has no DSL counterpart, but dropping it must not discard the type.
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'string', allOf: [{ minLength: 1 }] }), { type: 'string' });
  // An object whose keys are only pattern-constrained still lowers to an open object.
  assert.deepEqual(convertJsonSchemaToValueSpec({ type: 'object', patternProperties: { '^a': { type: 'string' } } }), {
    type: 'object',
    properties: {},
    additionalProperties: true,
  });
});

test('buildParameterSpec produces the implicit property map', () => {
  const parameters = buildParameterSpec({
    type: 'object',
    properties: { query: { type: 'string', description: 'search text' } },
    required: ['query'],
  });
  assert.deepEqual(parameters, { query: { type: 'string', description: 'search text', required: true } });
  assert.deepEqual(buildParameterSpec(undefined), {});
});

test('a tool definition is namespaced, calls the raw name, and validates args', async () => {
  const calls = [];
  const [built] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 5_000,
    tools: [
      {
        name: 'search_pages',
        description: 'Search FlowUs pages',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
        annotations: { readOnlyHint: true },
      },
    ],
    callTool: async (rawName, args) => {
      calls.push({ rawName, args });
      return { text: 'two hits', blocks: [{ type: 'text', text: 'two hits' }], isError: false };
    },
  });

  assert.equal(built.publicName, 'mcp__flowus__search_pages');
  assert.equal(built.rawName, 'search_pages');
  assert.equal(built.definition.name, 'mcp__flowus__search_pages');
  assert.equal(built.definition.timeoutMs, 5_000);
  assert.equal(built.definition.isConcurrencySafe({ query: 'x' }), true);

  const value = await built.definition.execute({ query: 'weekly' }, { signal: new AbortController().signal });
  assert.deepEqual(calls, [{ rawName: 'search_pages', args: { query: 'weekly' } }]);
  assert.deepEqual(value, { text: 'two hits', blocks: [{ type: 'text', text: 'two hits' }], isError: false });
  assert.deepEqual(built.definition.output.render({ query: 'weekly' }, value), [{ type: 'text', text: 'two hits' }]);
});

test('an oversized structured result is bounded in the rendered block', () => {
  const value = { text: '', blocks: [], structuredContent: { blob: 'x'.repeat(50_000) }, isError: false };
  const blocks = renderCallResult(value, 1_000);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0].text, /characters omitted/u);
  assert.ok(blocks[0].text.length < 2_000);
  // The default budget leaves a normal result untouched.
  const small = renderCallResult({ text: 'ok', blocks: [], structuredContent: { a: 1 }, isError: false });
  assert.deepEqual(small, [
    { type: 'text', text: 'ok' },
    { type: 'text', text: '\n\n{\n  "a": 1\n}' },
  ]);
});

test('every published tool carries a readable call card', () => {
  const [search, create] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [
      { name: 'flowus_search_text', description: 'Search', inputSchema: { type: 'object', properties: { query: { type: 'string' } } }, annotations: { readOnlyHint: true } },
      { name: 'flowus_create_page', description: 'Create', inputSchema: { type: 'object', properties: { parent_id: { type: 'string' } } }, annotations: { readOnlyHint: false } },
    ],
    callTool: async () => ({ text: '', blocks: [], isError: false }),
  });

  assert.deepEqual(search.definition.presentCall({ query: 'weekly report' }), {
    card: 'generic',
    kind: 'search',
    title: 'FlowUs · search text: weekly report',
  });
  // No hint argument: the card still says what the call is.
  assert.deepEqual(create.definition.presentCall({}), {
    card: 'generic',
    kind: 'edit',
    title: 'FlowUs · create page',
  });
  assert.equal(create.definition.presentCall({ parent_id: 'abc123' }).title, 'FlowUs · create page: abc123');
});

test('the call-card kind follows the tool name, not only the read-only hint', () => {
  const build = (name, readOnly) =>
    buildFlowusToolDefinitions({
      serverName: 'flowus',
      toolCallTimeoutMs: 1_000,
      tools: [{ name, description: name, inputSchema: { type: 'object' }, annotations: { readOnlyHint: readOnly } }],
      callTool: async () => ({ text: '', blocks: [], isError: false }),
    })[0].definition.presentCall({}).kind;

  assert.equal(build('flowus_search_semantic', true), 'search');
  assert.equal(build('flowus_fetch', true), 'fetch');
  assert.equal(build('flowus_get_page', true), 'read');
  assert.equal(build('flowus_list_pages', true), 'read');
  assert.equal(build('flowus_edit_page_text', false), 'edit');
  // An unknown verb falls back to the server's own hint.
  assert.equal(build('flowus_weird_thing', true), 'read');
  assert.equal(build('flowus_weird_thing', false), 'edit');
});

test('the card helpers are pure and reusable', () => {
  assert.equal(humanToolLabel('flowus_get_page_markdown'), 'get page markdown');
  assert.equal(presentCallTitle('flowus_search_text', { query: ['a', 'b'] }), 'FlowUs · search text: a, b');
  assert.equal(presentCallTitle('flowus_get_page', { page_id: 'p1' }), 'FlowUs · get page: p1');
  assert.equal(presentCallTitle('flowus_get_page', { page_id: 'x'.repeat(200) }).length, 'FlowUs · get page: '.length + 60);
  assert.equal(presentCallTitle('flowus_get_page', null), 'FlowUs · get page');
  assert.equal(toolCallKind('flowus_help', true), 'read');
});

test('deferred loading is opt-in and lands on every definition', () => {
  const tools = [
    { name: 'flowus_help', description: 'Help', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
    { name: 'flowus_create_page', description: 'Create', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
  ];
  const eager = buildFlowusToolDefinitions({ serverName: 'flowus', toolCallTimeoutMs: 1_000, tools, callTool: async () => ({ text: '', blocks: [], isError: false }) });
  for (const built of eager) assert.equal(built.definition.deferLoading, undefined, 'off by default');

  const deferred = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools,
    deferLoading: true,
    callTool: async () => ({ text: '', blocks: [], isError: false }),
  });
  for (const built of deferred) assert.equal(built.definition.deferLoading, true);
});

test('a server-side error result fails the call', async () => {
  const [built] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [{ name: 'bad', description: 'fails', inputSchema: { type: 'object' } }],
    callTool: async () => ({ text: 'permission denied', blocks: [], isError: true }),
  });
  await assert.rejects(built.definition.execute({}, { signal: new AbortController().signal }), /permission denied/u);
});

test('invalid model arguments are rejected before the call', async () => {
  let called = false;
  const [built] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [
      {
        name: 'strict',
        description: 'needs a query',
        inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] },
      },
    ],
    callTool: async () => {
      called = true;
      return { text: '', blocks: [], isError: false };
    },
  });
  await assert.rejects(built.definition.execute({}, { signal: new AbortController().signal }), /query/u);
  assert.equal(called, false);
});

test('a duplicate public name rejects the whole generation', () => {
  assert.throws(
    () =>
      buildFlowusToolDefinitions({
        serverName: 'flowus',
        toolCallTimeoutMs: 1_000,
        tools: [
          { name: 'dup', description: 'a', inputSchema: { type: 'object' } },
          { name: 'dup', description: 'b', inputSchema: { type: 'object' } },
        ],
        callTool: async () => ({ text: '', blocks: [], isError: false }),
      }),
    /listed tool "dup" twice/u,
  );
});

test('a tool requiring the task extension is skipped, not registered', () => {
  const logs = [];
  const built = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [
      { name: 'async_task', description: 'task', inputSchema: { type: 'object' }, execution: { taskSupport: 'required' } },
      { name: 'sync_tool', description: 'sync', inputSchema: { type: 'object' } },
    ],
    callTool: async () => ({ text: '', blocks: [], isError: false }),
    log: (message) => logs.push(message),
  });
  assert.deepEqual(built.map((tool) => tool.rawName), ['sync_tool']);
  assert.match(logs.join('\n'), /task execution extension/u);
});

test('read-only annotations only opt into parallel dispatch', () => {
  const [readOnly] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [{ name: 'read', description: 'r', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }],
    callTool: async () => ({ text: '', blocks: [], isError: false }),
  });
  const [writer] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [{ name: 'write', description: 'w', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } }],
    callTool: async () => ({ text: '', blocks: [], isError: false }),
  });
  assert.equal(readOnly.definition.isConcurrencySafe({}), true);
  assert.equal(writer.definition.isConcurrencySafe({}), false);
});

test('renderCallResult always renders something and appends structured content', () => {
  assert.deepEqual(renderCallResult({ text: 'hi', isError: false }), [{ type: 'text', text: 'hi' }]);
  assert.deepEqual(renderCallResult({ text: '', isError: false }), [{ type: 'text', text: '(FlowUs returned no content)' }]);
  const rendered = renderCallResult({ text: 'hi', structuredContent: { n: 1 }, isError: false });
  assert.equal(rendered.length, 2);
  assert.match(rendered[1].text, /"n": 1/u);
});

test('describeTool falls back to the title and always names the raw tool', () => {
  assert.equal(describeTool({ name: 'a', description: 'Does A' }), 'Does A\n(FlowUs MCP tool: a)');
  assert.equal(describeTool({ name: 'a', title: 'Tool A' }), 'Tool A\n(FlowUs MCP tool: a)');
  assert.equal(describeTool({ name: 'a' }), 'FlowUs MCP tool "a"');
});

test('a read-only tool passes its replay permission to the session', async () => {
  const seen = [];
  const [readTool, writeTool] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [
      { name: 'flowus_search_text', description: 'Search', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } },
      { name: 'flowus_create_page', description: 'Create', inputSchema: { type: 'object' }, annotations: { readOnlyHint: false } },
    ],
    callTool: async (rawName, args, options) => {
      seen.push({ rawName, idempotent: options.idempotent });
      return { text: 'ok', blocks: [], isError: false };
    },
  });

  await readTool.definition.execute({}, { signal: new AbortController().signal });
  await writeTool.definition.execute({}, { signal: new AbortController().signal });
  assert.deepEqual(seen, [
    { rawName: 'flowus_search_text', idempotent: true },
    { rawName: 'flowus_create_page', idempotent: false },
  ]);
});

test('a transport failure reaches the model without the gateway markup', async () => {
  const [built] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [{ name: 'flowus_search_text', description: 'Search', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }],
    callTool: async () => {
      throw Object.assign(new Error('Error POSTing to endpoint: <html><body>503 Service Temporarily Unavailable</body></html>'), { status: 503 });
    },
  });

  await assert.rejects(built.definition.execute({}, { signal: new AbortController().signal }), (error) => {
    assert.match(error.message, /HTTP 503/u);
    assert.ok(!/[<>]/u.test(error.message), 'no markup in the model-facing error');
    return true;
  });
});

// --- presentation metadata (the Web toolviews' replay-stable input) ---

/** A page as the live FlowUs server returns it. */
const pagePayload = {
  object: 'page',
  id: '241e993e-5c48-46bc-be5e-ae605f45baaf',
  url: 'https://flowus.cn/241e993e-5c48-46bc-be5e-ae605f45baaf',
  properties: { title: { id: 'title', type: 'title', title: [{ plain_text: 'Weekly report — week 12', text: { content: 'Weekly report — week 12' } }] } },
};

test('a page result becomes a page card with bounded title, id and http(s) url', () => {
  const meta = buildPresentationMeta('flowus_get_page', { text: '{}', blocks: [], structuredContent: pagePayload, isError: false });
  assert.deepEqual(meta, {
    v: 1,
    tool: 'flowus_get_page',
    kind: 'page',
    title: 'Weekly report — week 12',
    id: '241e993e-5c48-46bc-be5e-ae605f45baaf',
    url: 'https://flowus.cn/241e993e-5c48-46bc-be5e-ae605f45baaf',
  });
});

test('presentation metadata is pure and deterministic', () => {
  const value = { text: 'x', blocks: [], structuredContent: pagePayload, isError: false };
  const first = buildPresentationMeta('flowus_create_page', value);
  const second = buildPresentationMeta('flowus_create_page', value);
  assert.deepEqual(first, second);
  assert.notEqual(first, second, 'a fresh object every call');
  assert.deepEqual(Object.keys(first), ['v', 'tool', 'kind', 'title', 'id', 'url']);
  assert.equal(first.tool, 'flowus_create_page');
  first.title = 'mutated';
  assert.equal(buildPresentationMeta('flowus_create_page', value).title, 'Weekly report — week 12', 'no shared mutable state');
});

test('a search result becomes a search card with at most five compact items', () => {
  const results = Array.from({ length: 8 }, (_, index) => ({
    object: 'page',
    id: `id-${index}`,
    url: `https://flowus.cn/id-${index}`,
    title: `Result ${index}`,
    body: 'never copied',
  }));
  const meta = buildPresentationMeta('flowus_search_text', {
    text: '',
    blocks: [],
    structuredContent: { object: 'list', results, has_more: true, next_cursor: 'c1' },
    isError: false,
  });
  assert.equal(meta.kind, 'search');
  assert.equal(meta.count, 8);
  assert.equal(meta.hasMore, true);
  assert.equal(meta.items.length, 5);
  assert.deepEqual(meta.items[0], { object: 'page', id: 'id-0', title: 'Result 0', url: 'https://flowus.cn/id-0' });
  assert.equal(meta.items[0].body, undefined);
  assert.equal(meta.items[4].id, 'id-4');
  assert.equal(meta.next_cursor, undefined);
});

test('a non-search list payload is a list card and carries no hasMore unless true', () => {
  const meta = buildPresentationMeta('flowus_list_pages', {
    text: '',
    blocks: [],
    structuredContent: { object: 'list', results: [{ id: 'p1', title: 'Child', url: 'https://flowus.cn/p1' }], has_more: false },
    isError: false,
  });
  assert.equal(meta.kind, 'list');
  assert.equal(meta.count, 1);
  assert.equal(meta.hasMore, undefined);
  assert.equal(meta.items[0].title, 'Child');
});

test('an array root is treated as a list', () => {
  const meta = buildPresentationMeta('flowus_get_block_children', {
    text: '[]',
    blocks: [],
    structuredContent: [{ object: 'block', id: 'b1' }],
    isError: false,
  });
  assert.equal(meta.kind, 'list');
  assert.equal(meta.count, 1);
  assert.equal(meta.items[0].object, 'block');
});

test('structuredContent is preferred and a JSON text projection is the fallback', () => {
  const fromText = buildPresentationMeta('flowus_get_page', { text: JSON.stringify(pagePayload), blocks: [], isError: false });
  assert.equal(fromText.kind, 'page');
  assert.equal(fromText.title, 'Weekly report — week 12');

  const structured = buildPresentationMeta('flowus_get_page', {
    text: JSON.stringify({ ...pagePayload, id: 'from-text' }),
    blocks: [],
    structuredContent: pagePayload,
    isError: false,
  });
  assert.equal(structured.id, pagePayload.id, 'structuredContent wins');

  const prose = buildPresentationMeta('flowus_get_page_markdown', { text: '# Heading\n\nSome markdown body', blocks: [], isError: false });
  assert.deepEqual(prose, { v: 1, tool: 'flowus_get_page_markdown', kind: 'other' });

  const fenced = buildPresentationMeta('flowus_get_page', { text: '```json\n' + JSON.stringify(pagePayload) + '\n```', blocks: [], isError: false });
  assert.equal(fenced.kind, 'other', 'a fenced block is not parsed as the payload');
});

test('an oversized text projection is not parsed', () => {
  const big = { object: 'page', id: 'p1', title: 'x', padding: 'z'.repeat(300_001) };
  const meta = buildPresentationMeta('flowus_get_page', { text: JSON.stringify(big), blocks: [], isError: false });
  assert.equal(meta.kind, 'other');
});

test('a workspace result keeps the workspace name but no id/url', () => {
  const meta = buildPresentationMeta('flowus_get_space', {
    text: '',
    blocks: [],
    structuredContent: { object: 'workspace', id: '5593d58a', name: 'blksword' },
    isError: false,
  });
  assert.equal(meta.kind, 'workspace');
  assert.equal(meta.title, 'blksword');
  assert.equal(meta.id, '5593d58a');
});

test('a workspace directory counts entries across the four sections', () => {
  const meta = buildPresentationMeta('flowus_list_workspace_directory', {
    text: '',
    blocks: [],
    structuredContent: {
      object: 'workspace_directory',
      favorites: { results: [] },
      team: { results: [{ id: 't1' }, { id: 't2' }] },
      shared: [{ id: 's1' }],
      private: { results: [{ id: 'p1' }] },
    },
    isError: false,
  });
  assert.equal(meta.kind, 'workspace_directory');
  assert.equal(meta.count, 4);
  assert.equal(meta.items, undefined);
});

test('an error payload becomes an error card with its message facts only', () => {
  const meta = buildPresentationMeta('flowus_list_pages', {
    text: '',
    blocks: [],
    structuredContent: { object: 'error', code: 'not_found', message: 'Page not found', id: 'p1', status: 404 },
    isError: true,
  });
  assert.equal(meta.kind, 'error');
  assert.equal(meta.id, 'p1');
  assert.equal(meta.title, undefined, 'the error message is not copied into the title');
});

test('a database, block or mind map payload maps to its kind', () => {
  for (const [object, kind] of [['database', 'database'], ['block', 'block'], ['mind_map', 'mind_map']]) {
    const meta = buildPresentationMeta('flowus_get_database', { text: '', blocks: [], structuredContent: { object, id: 'x1', title: 'T' }, isError: false });
    assert.equal(meta.kind, kind, object);
    assert.equal(meta.title, 'T');
  }
});

test('only http(s) urls are copied into metadata', () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///etc/passwd', 'ftp://x', 'flowus.cn/abc']) {
    const meta = buildPresentationMeta('flowus_get_page', { text: '', blocks: [], structuredContent: { ...pagePayload, url }, isError: false });
    assert.equal(meta.url, undefined, url);
  }
  const keep = buildPresentationMeta('flowus_get_page', { text: '', blocks: [], structuredContent: { ...pagePayload, url: 'http://example.test/p' }, isError: false });
  assert.equal(keep.url, 'http://example.test/p');
});

test('individual facts are capped and unknown or malformed payloads degrade to other', () => {
  const longTitle = 't'.repeat(500);
  const meta = buildPresentationMeta('flowus_get_page', {
    text: '',
    blocks: [],
    structuredContent: { object: 'page', id: 'i'.repeat(300), title: longTitle, url: 'https://example.test/' + 'u'.repeat(600) },
    isError: false,
  });
  assert.equal(meta.title.length, 120);
  assert.equal(meta.id.length, 80);
  assert.equal(meta.url.length, 300);
  assert.equal(meta.kind, 'page');

  assert.deepEqual(buildPresentationMeta('flowus_help', { text: 'help text', blocks: [], isError: false }), { v: 1, tool: 'flowus_help', kind: 'other' });
  assert.deepEqual(buildPresentationMeta('flowus_get_page', undefined), { v: 1, tool: 'flowus_get_page', kind: 'other' });
  assert.deepEqual(buildPresentationMeta('flowus_get_page', { text: '', blocks: [], structuredContent: '{"bad json"', isError: false }), {
    v: 1,
    tool: 'flowus_get_page',
    kind: 'other',
  });
  const weird = buildPresentationMeta(undefined, { text: '', blocks: [], structuredContent: { object: 'page', title: ['nested'] }, isError: false });
  assert.deepEqual(weird, { v: 1, tool: 'undefined', kind: 'page', title: 'nested' });
  // A non-string tool name degrades safely; a payload with a throwing getter still yields a valid meta.
  const hostile = { text: '', blocks: [], isError: false };
  Object.defineProperty(hostile, 'structuredContent', { get() { throw new Error('boom'); } });
  assert.deepEqual(buildPresentationMeta('flowus_get_page', hostile), { v: 1, tool: 'flowus_get_page', kind: 'other' });
  void longTitle;
});

test('the serialized metadata stays within the 1500-character budget', () => {
  const results = Array.from({ length: 5 }, (_, index) => ({
    object: 'page',
    id: `id-${index}`,
    title: 't'.repeat(120),
    url: `https://flowus.cn/${'u'.repeat(280)}${index}`,
  }));
  const meta = buildPresentationMeta('flowus_search_text', {
    text: '',
    blocks: [],
    structuredContent: { object: 'list', results, has_more: true },
    isError: false,
  });
  assert.ok(JSON.stringify(meta).length <= 1500, `meta length: ${JSON.stringify(meta).length}`);
  assert.equal(meta.kind, 'search');
  assert.equal(meta.count, 5);
  assert.ok(Array.isArray(meta.items) && meta.items.length < 5, 'tail rows were dropped to fit');
});

test('each built definition carries output.presentationMeta that delegates to buildPresentationMeta', async () => {
  const [built] = buildFlowusToolDefinitions({
    serverName: 'flowus',
    toolCallTimeoutMs: 1_000,
    tools: [{ name: 'flowus_get_page', description: 'Read a page', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }],
    callTool: async () => ({ text: '', blocks: [], structuredContent: pagePayload, isError: false }),
  });
  assert.equal(typeof built.definition.output.presentationMeta, 'function');
  const value = { text: '', blocks: [], structuredContent: pagePayload, isError: false };
  assert.deepEqual(built.definition.output.presentationMeta({ page_id: 'ignored' }, value), buildPresentationMeta('flowus_get_page', value));
  // The projector reads no arguments at all: a different args object yields the same meta.
  assert.deepEqual(built.definition.output.presentationMeta({}, value), built.definition.output.presentationMeta({ page_id: 'other' }, value));
});
