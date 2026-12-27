/**
 * Tests for the browser half (`lib/client.js`).
 *
 * The bundle is a classic script that only calls
 * `window.__ModuleLoader__.load(...)`, so the test captures that registration,
 * builds the factory with the shell's platform modules stubbed, and drives the
 * page's pure projections — the dictionary, the view model, the host-route
 * calls and one full render — without a browser.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { API_ROUTES } from '../lib/http-api.js';
import { SCOPE_API_ROUTES } from '../lib/scope-api.js';

/** @type {any[]} */
const registrations = [];
globalThis.window = {
  __ModuleLoader__: {
    load(registration) {
      registrations.push(registration);
    },
  },
};
await import('../lib/client.js');

const registration = registrations[0];

/** @type {any} */
let hookState;
const fakeReact = {
  useState: (initial) => [hookState ?? initial, () => {}],
  useEffect: () => {},
  useCallback: (callback) => callback,
  useMemo: (factory) => factory(),
  useRef: (initial) => ({ current: initial }),
};
const fakeJsxRuntime = {
  jsx: (type, props) => ({ type, props }),
  jsxs: (type, props) => ({ type, props }),
  Fragment: Symbol('Fragment'),
};
const fakePrimitives = {
  Button: (props) => ({ type: 'Button', props }),
  Input: (props) => ({ type: 'Input', props }),
  Tag: (props) => ({ type: 'Tag', props }),
  StateDot: (props) => ({ type: 'StateDot', props }),
};
const requestedModules = [];
const shellRequire = (id) => {
  requestedModules.push(id);
  if (id === 'react') return fakeReact;
  if (id === 'react/jsx-runtime') return fakeJsxRuntime;
  if (id === '@deepseek-ai/dsh-client-ui-primitives') return fakePrimitives;
  if (id === 'react-dom') return { createPortal: (node) => node };
  throw new Error(`unexpected require("${id}")`);
};

const client = registration.factory(shellRequire);
const { NS, statusViewModel, filterTools, timeAgo, describeAgo, FlowusSettingsPage, en, zh, api } = client.__internals;

/** Dictionary reader mirroring the framework's `t`, including `{placeholder}` substitution. */
const t = (key, values) => {
  const raw = en[key] ?? key;
  return values ? raw.replace(/\{(\w+)\}/gu, (_, name) => String(values[name] ?? '')) : raw;
};

/** Collect every string rendered in a (stubbed) element tree. */
function collectText(node, out = []) {
  if (node === null || node === undefined || node === false || node === true) return out;
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node));
    return out;
  }
  if (Array.isArray(node)) {
    for (const child of node) collectText(child, out);
    return out;
  }
  if (typeof node === 'object' && 'props' in node) collectText(node.props.children, out);
  return out;
}

/** Collect every Tag in a (stubbed) element tree as `{ tone, label }`. */
function collectTags(node, out = []) {
  if (!node || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const child of node) collectTags(child, out);
    return out;
  }
  if (!('props' in node)) return out;
  if (node.type === fakePrimitives.Tag) {
    out.push({ tone: node.props.tone, label: collectText(node.props.children).join('') });
  }
  collectTags(node.props.children, out);
  return out;
}

const snapshotOf = (overrides = {}) => ({
  plugin: { name: '@blksword/dsh-flowus', version: '0.1.0', serverName: 'flowus' },
  server: {
    url: 'https://mcp.flowus.cn/message',
    namespace: 'mcp__flowus__',
    statePath: 'C:\\Users\\me\\.dsh\\flowus\\oauth.json',
    scope: 'all',
    callbackUrl: 'http://127.0.0.1:42813/callback',
  },
  authorization: { configured: false, scope: 'all', expiresAt: null, expired: null, hasRefreshToken: false },
  connection: { connected: false, toolCount: 0, lastSyncAt: null, serverName: null, serverVersion: null },
  lastError: null,
  login: {
    phase: 'idle',
    authorizationUrl: null,
    redirectUrl: null,
    portFallback: false,
    startedAt: null,
    finishedAt: null,
    error: null,
    toolCount: null,
  },
  policy: { readOnly: false, writeApproval: 'off', dangerousTools: [], approvalRequired: false },
  skill: {
    enabled: true,
    registered: true,
    count: 4,
    names: ['flowus', 'flowus-weekly-report', 'flowus-meeting-notes', 'flowus-trash-restore'],
  },
  tools: [],
  ...overrides,
});

test('the bundle registers exactly one factory under the package name', () => {
  assert.equal(registrations.length, 1);
  assert.equal(registration.id, '@blksword/dsh-flowus');
  assert.equal(typeof registration.factory, 'function');
  assert.deepEqual(requestedModules, ['react', 'react/jsx-runtime', '@deepseek-ai/dsh-client-ui-primitives', 'react-dom']);
});

test('the factory returns a cordis plugin face for the browser', () => {
  assert.deepEqual(client.inject, ['slots', 'locale']);
  assert.equal(typeof client.apply, 'function');
  assert.equal(NS, 'settings.flowus');
});

test('both dictionaries carry exactly the same keys, all non-empty', () => {
  const english = Object.keys(en).sort();
  const chinese = Object.keys(zh).sort();
  assert.deepEqual(chinese, english);
  for (const key of english) {
    assert.equal(typeof en[key], 'string');
    assert.ok(en[key].length > 0, `en.${key}`);
    assert.ok(zh[key].length > 0, `zh.${key}`);
  }
  assert.equal(en.nav, 'FlowUs');
  assert.equal(zh.toolsCount, '已注册 {count} 个工具');
});

test('apply registers the dictionaries and one settings.section page', () => {
  const dictionaryCalls = [];
  const slotCalls = [];
  const effects = [];
  const ctx = {
    locale: {
      bind: (namespace) => {
        assert.equal(namespace, NS);
        return t;
      },
      register: (namespace, dictionaries) => {
        dictionaryCalls.push({ namespace, dictionaries });
        return () => {};
      },
    },
    slots: {
      inject: (name, callback) => {
        slotCalls.push({ kind: 'inject', name });
        return callback();
      },
      register: (descriptor, component) => {
        slotCalls.push({ kind: 'register', descriptor, component });
        return () => {};
      },
    },
    effect: (callback) => {
      const disposer = callback();
      effects.push(typeof disposer);
      return () => {};
    },
  };

  client.apply(ctx);

  assert.equal(dictionaryCalls.length, 1);
  assert.equal(dictionaryCalls[0].namespace, NS);
  assert.deepEqual(dictionaryCalls[0].dictionaries, { en, zh });
  assert.deepEqual(slotCalls[0], { kind: 'inject', name: 'settings.section' });
  const registrationCall = slotCalls[1];
  assert.equal(registrationCall.kind, 'register');
  assert.deepEqual(
    {
      name: registrationCall.descriptor.name,
      id: registrationCall.descriptor.id,
      order: registrationCall.descriptor.order,
      locale: registrationCall.descriptor.locale,
    },
    { name: 'settings.section', id: 'flowus', order: 32, locale: NS },
  );
  assert.equal(registrationCall.descriptor.label(), 'FlowUs');
  assert.deepEqual(registrationCall.descriptor.inject(), {});
  assert.equal(typeof registrationCall.component, 'function');
  // The old test ended here; the tool-view injection below is asserted in the
  // dedicated test further down.
});

test('every host route the page calls exists in the host route table', async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, method: init?.method });
    return {
      ok: true,
      status: 200,
      json: async () => ({ ok: true, snapshot: snapshotOf() }),
    };
  };
  try {
    await api.status();
    await api.login();
    await api.cancelLogin();
    await api.logout();
    await api.reload();
    await api.scope('session-1', true);
    await api.setScope('session-1', [{ id: 'p-1', title: 'Page' }]);
    await api.clearScope('session-1');
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.deepEqual(
    calls.map((call) => `${call.url} ${call.method}`),
    [
      '/flowus/api/status GET',
      '/flowus/api/login POST',
      '/flowus/api/login-cancel POST',
      '/flowus/api/logout POST',
      '/flowus/api/reload POST',
      '/flowus/api/scope?sessionId=session-1&available=1 GET',
      '/flowus/api/scope/set POST',
      '/flowus/api/scope/clear POST',
    ],
  );
  const hostRoutes = new Set([...API_ROUTES, ...SCOPE_API_ROUTES].map((route) => `${route.path} ${route.method}`));
  for (const call of calls) {
    const path = call.url.split('?')[0];
    assert.ok(hostRoutes.has(`${path} ${call.method}`), `host route missing for ${call.url}`);
  }
});

test('a failed fetch reports the HTTP status and a rejected envelope reports its message', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
    await assert.rejects(api.status(), /HTTP 401/u);
    globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ ok: false, error: 'not authorized yet' }) });
    await assert.rejects(api.login(), /not authorized yet/u);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('the view model reports the unauthorized state', () => {
  const model = statusViewModel(snapshotOf(), t);
  assert.equal(model.badge.dot, 'warning');
  assert.equal(model.badge.tone, 'warning');
  assert.equal(model.badge.title, 'Not authorized');
  assert.match(model.badge.detail, /Sign in with FlowUs/u);
  assert.equal(model.canSignIn, true);
  assert.equal(model.canSignOut, false);
  assert.equal(model.toolsEmpty, true);
  assert.equal(model.toolsTitle, 'Tools (0)');
  assert.equal(model.error, null);
  const labels = model.facts.map((fact) => fact.label);
  assert.deepEqual(labels, [
    'MCP endpoint',
    'Tool namespace',
    'Credential file',
    'Scope',
    'Expires',
    'Refresh token',
    'Write policy',
    'Callback URL',
    'FlowUs skills',
  ]);
  assert.equal(model.facts[1].value, 'mcp__flowus__*');
});

test('the view model shows the callback URI and marks a port fallback', () => {
  const configured = Object.fromEntries(
    statusViewModel(snapshotOf(), t).facts.map((fact) => [fact.key, fact.value]),
  );
  assert.equal(configured.callback, 'http://127.0.0.1:42813/callback');
  assert.equal(configured.policy, 'No confirmation');
  assert.match(configured.skill, /4 registered/u);
  assert.match(configured.skill, /flowus-trash-restore/u);

  const fallback = Object.fromEntries(
    statusViewModel(
      snapshotOf({
        login: {
          phase: 'pending',
          authorizationUrl: 'https://api.flowus.cn/oauth/authorize?client_id=abc',
          redirectUrl: 'http://127.0.0.1:54999/callback',
          portFallback: true,
          startedAt: 1,
          finishedAt: null,
          error: null,
          toolCount: null,
        },
      }),
      t,
    ).facts.map((fact) => [fact.key, fact.value]),
  );
  assert.match(fallback.callback, /127\.0\.0\.1:54999/u);
  assert.match(fallback.callback, /fallback port/u);
});

test('a host without the skill registry reports the skill as unregistered', () => {
  const facts = Object.fromEntries(
    statusViewModel(snapshotOf({ skill: { enabled: true, registered: false, count: 0, names: [] } }), t).facts.map((fact) => [fact.key, fact.value]),
  );
  assert.equal(facts.skill, 'no');
});

test('the write policy fact names read-only and each approval mode', () => {
  const factOf = (policy) =>
    statusViewModel(snapshotOf({ policy }), t).facts.find((fact) => fact.key === 'policy').value;
  assert.equal(factOf({ readOnly: true, writeApproval: 'off', dangerousTools: [] }), 'Read-only (write tools hidden)');
  assert.equal(factOf({ readOnly: false, writeApproval: 'dangerous', dangerousTools: [] }), 'Confirm dangerous writes');
  assert.equal(factOf({ readOnly: false, writeApproval: 'all', dangerousTools: [] }), 'Confirm every write');
  assert.equal(factOf({ readOnly: false, writeApproval: 'off', dangerousTools: [] }), 'No confirmation');
});

test('a pre-policy snapshot without policy or skill names still renders', () => {
  const legacy = snapshotOf();
  delete legacy.policy;
  legacy.skill = { enabled: true, registered: true };
  const facts = Object.fromEntries(statusViewModel(legacy, t).facts.map((fact) => [fact.key, fact.value]));
  assert.equal(facts.policy, undefined);
  assert.equal(facts.skill, '1 registered');
});

test('the view model reports the connected state with its tool count', () => {
  const model = statusViewModel(
    snapshotOf({
      authorization: { configured: true, scope: 'all', expiresAt: '2026-10-11T23:00:00.000Z', expired: false, hasRefreshToken: true },
      connection: { connected: true, toolCount: 3, lastSyncAt: '2026-10-11T22:00:00.000Z', serverName: 'flowus', serverVersion: '1.0.0' },
      tools: [
        { name: 'mcp__flowus__search_pages', rawName: 'search_pages', description: 'Search pages\nmore' },
        { name: 'mcp__flowus__read_page', rawName: 'read_page', description: '' },
        { name: 'mcp__flowus__list_databases', rawName: 'list_databases', description: 'List databases' },
      ],
    }),
    t,
  );
  assert.equal(model.badge.dot, 'done');
  assert.equal(model.badge.tone, 'success');
  assert.equal(model.badge.title, 'Connected');
  assert.equal(model.badge.tag, '3 tool(s) published');
  assert.equal(model.canSignOut, true);
  assert.equal(model.tools.length, 3);
  assert.ok(model.facts.some((fact) => fact.key === 'lastSync'));
  assert.equal(model.error, null);
});

test('the view model reports a pending login and a failure', () => {
  const pending = statusViewModel(
    snapshotOf({
      login: {
        phase: 'pending',
        authorizationUrl: 'https://api.flowus.cn/oauth/authorize?client_id=abc',
        startedAt: 1,
        finishedAt: null,
        error: null,
        toolCount: null,
      },
    }),
    t,
  );
  assert.equal(pending.badge.dot, 'ongoing');
  assert.equal(pending.badge.tone, 'info');
  assert.equal(pending.loginPhase, 'pending');
  assert.equal(pending.canSignIn, false);
  assert.match(pending.loginUrl, /^https:\/\/api\.flowus\.cn\/oauth\/authorize/u);

  const failed = statusViewModel(
    snapshotOf({
      login: { phase: 'failed', authorizationUrl: null, startedAt: 1, finishedAt: 2, error: 'user denied access', toolCount: null },
    }),
    t,
  );
  assert.equal(failed.badge.dot, 'error');
  assert.equal(failed.badge.tone, 'danger');
  assert.equal(failed.error, 'user denied access');
});

test('the view model survives an empty snapshot', () => {
  const model = statusViewModel(undefined, t);
  assert.equal(model.badge.dot, 'warning');
  assert.equal(model.tools.length, 0);
  assert.equal(model.facts[0].value, '—');
});

test('the page renders the loading state and a full ready state', () => {
  hookState = undefined;
  const loading = collectText(FlowusSettingsPage({ t })).join('\n');
  assert.match(loading, /Reading FlowUs state/u);

  hookState = {
    phase: 'ready',
    snapshot: snapshotOf({
      authorization: { configured: true, scope: 'all', expiresAt: null, expired: null, hasRefreshToken: true },
      connection: { connected: true, toolCount: 1, lastSyncAt: null, serverName: 'flowus', serverVersion: null },
      tools: [{ name: 'mcp__flowus__search_pages', rawName: 'search_pages', description: 'Search pages' }],
    }),
    error: undefined,
  };
  const rendered = collectText(FlowusSettingsPage({ t })).join('\n');
  hookState = undefined;
  assert.match(rendered, /^FlowUs$/mu);
  assert.match(rendered, /Connected/u);
  assert.match(rendered, /1 tool\(s\) published/u);
  assert.match(rendered, /Tools \(1\)/u);
  assert.match(rendered, /mcp__flowus__search_pages/u);
  assert.match(rendered, /Search pages/u);
  assert.match(rendered, /Sign out/u);
  assert.match(rendered, /MCP endpoint/u);
});

test('an authorized-but-disconnected page explains the session, not the credentials', () => {
  const model = statusViewModel(
    snapshotOf({ authorization: { configured: true, scope: 'all', expiresAt: null, expired: null, hasRefreshToken: true } }),
    t,
  );
  assert.equal(model.badge.title, 'Authorized, not connected');
  assert.match(model.badge.detail, /no MCP session is open/u);
  assert.equal(model.canSignIn, true);
  assert.equal(model.canSignOut, true);
});

test('the tool filter matches names and descriptions while AND-ing every term', () => {
  const tools = [
    { name: 'mcp__flowus__search_text', rawName: 'flowus_search_text', description: 'Search pages by keyword' },
    { name: 'mcp__flowus__create_page', rawName: 'flowus_create_page', description: 'Create a page' },
  ];
  assert.equal(filterTools(tools, '').length, 2);
  assert.deepEqual(
    filterTools(tools, 'create').map((tool) => tool.name),
    ['mcp__flowus__create_page'],
  );
  assert.deepEqual(
    filterTools(tools, 'page create').map((tool) => tool.name),
    ['mcp__flowus__create_page'],
  );
  // The raw name counts too, so either spelling finds the tool.
  assert.deepEqual(
    filterTools(tools, 'flowus_search').map((tool) => tool.name),
    ['mcp__flowus__search_text'],
  );
  assert.deepEqual(filterTools(tools, 'keyword'), [tools[0]]);
  assert.deepEqual(filterTools(tools, 'nothing'), []);

  const model = statusViewModel(
    snapshotOf({
      tools: [
        { name: 'a', rawName: 'a', description: 'alpha', readOnly: true },
        { name: 'b', rawName: 'b', description: 'beta', readOnly: false },
      ],
    }),
    t,
    'alpha',
  );
  assert.equal(model.toolsShown.length, 1);
  assert.equal(model.toolsTitle, 'Tools (2)');
  assert.equal(model.toolsSummary, '1 of 2 shown');
  assert.equal(model.toolsEmpty, false);
  assert.equal(model.tools[0].readOnly, true);

  const none = statusViewModel(snapshotOf({ tools: [{ name: 'a', rawName: 'a', description: 'alpha' }] }), t, 'zzz');
  assert.equal(none.toolsEmpty, true);
  assert.equal(none.toolsSummary, '0 of 1 shown');
  assert.equal(none.query, 'zzz');
});

test('ages render through coarse, localized buckets', () => {
  assert.deepEqual(timeAgo(1_000), { unit: 'now', count: 0 });
  assert.deepEqual(timeAgo(5 * 60_000), { unit: 'minutes', count: 5 });
  assert.deepEqual(timeAgo(3 * 3_600_000), { unit: 'hours', count: 3 });
  assert.deepEqual(timeAgo(4 * 86_400_000), { unit: 'days', count: 4 });
  assert.equal(describeAgo(t, 10_000), 'just now');
  assert.equal(describeAgo(t, 5 * 60_000), '5 min ago');
  assert.equal(describeAgo(t, Number.NaN), 'just now');
});

test('the view model carries relative times and the server version', () => {
  const now = Date.parse('2026-10-11T22:30:00.000Z');
  const model = statusViewModel(
    snapshotOf({
      authorization: { configured: true, scope: 'all', expiresAt: null, expired: null, hasRefreshToken: true },
      connection: { connected: true, toolCount: 1, lastSyncAt: '2026-10-11T22:00:00.000Z', serverName: 'flowus', serverVersion: '1.0.0' },
      login: {
        phase: 'pending',
        authorizationUrl: 'https://api.flowus.cn/oauth/authorize?x=1',
        startedAt: now - 70_000,
        finishedAt: null,
        error: null,
        toolCount: null,
      },
    }),
    t,
    '',
    now,
  );
  const byKey = Object.fromEntries(model.facts.map((fact) => [fact.key, fact.value]));
  assert.equal(byKey.version, '1.0.0');
  assert.match(byKey.lastSync, /30 min ago/u);
  assert.equal(model.loginElapsed, '1 min ago');
  assert.equal(model.statePath, 'C:\\Users\\me\\.dsh\\flowus\\oauth.json');
});

test('the rendered tool list labels read-only and write tools', () => {
  hookState = {
    phase: 'ready',
    snapshot: snapshotOf({
      connection: { connected: true, toolCount: 2, lastSyncAt: null, serverName: 'flowus', serverVersion: null },
      tools: [
        { name: 'mcp__flowus__search_text', rawName: 'flowus_search_text', description: 'Search', readOnly: true },
        { name: 'mcp__flowus__create_page', rawName: 'flowus_create_page', description: 'Create', readOnly: false },
      ],
    }),
    error: undefined,
  };
  const tree = FlowusSettingsPage({ t });
  hookState = undefined;
  const rendered = collectText(tree).join('\n');
  assert.match(rendered, /read-only/u);
  assert.match(rendered, /write/u);
  assert.match(rendered, /Tools \(2\)/u);

  // Every label needs a filled capsule: the primitives' `quiet` tone sets no
  // background, which is how the read-only tag once rendered as bare text.
  const tags = collectTags(tree);
  assert.deepEqual(
    tags.map((tag) => [tag.tone, tag.label]),
    [
      ['neutral', 'read-only'],
      ['warning', 'write'],
    ],
  );
  for (const tag of tags) assert.notEqual(tag.tone, 'quiet', 'quiet has no fill');
});

test('a transient failure is announced as self-healing, a fatal one is not', () => {
  const transient = statusViewModel(snapshotOf({ lastErrorKind: 'gateway', lastError: 'FlowUs gateway is temporarily unavailable (HTTP 503)' }), t);
  assert.equal(transient.errorTransient, true);

  for (const kind of ['transient', 'gateway']) {
    assert.equal(statusViewModel(snapshotOf({ lastErrorKind: kind, lastError: 'x' }), t).errorTransient, true, kind);
  }
  for (const kind of ['auth', 'session', 'concurrency', 'terminal', null, undefined]) {
    assert.equal(statusViewModel(snapshotOf({ lastErrorKind: kind, lastError: 'x' }), t).errorTransient, false, String(kind));
  }

  hookState = {
    phase: 'ready',
    snapshot: snapshotOf({ lastErrorKind: 'gateway', lastError: 'FlowUs gateway is temporarily unavailable (HTTP 503)' }),
    error: undefined,
  };
  const rendered = collectText(FlowusSettingsPage({ t })).join('\n');
  hookState = undefined;
  assert.match(rendered, /temporarily unavailable/u);
  assert.match(rendered, /retries automatically/u);
});

// --- FlowUs tool views (keyed tool.call.toolview slot) ---

const { FLOWUS_TOOL_NAMES, FLOWUS_TOOL_KEYS, FlowusToolRow, FlowusScopePicker, toolRowModel, normalizeMeta, toolActionLabel } = client.__internals;

test('apply registers the dictionaries, the settings page and every FlowUs tool view', () => {
  const dictionaryCalls = [];
  const slotCalls = [];
  const effects = [];
  const ctx = {
    locale: {
      bind: (namespace) => {
        assert.equal(namespace, NS);
        return t;
      },
      register: (namespace, dictionaries) => {
        dictionaryCalls.push({ namespace, dictionaries });
        return () => {};
      },
    },
    slots: {
      inject: (name, callback) => {
        slotCalls.push({ kind: 'inject', name });
        return callback();
      },
      register: (descriptor, component) => {
        slotCalls.push({ kind: 'register', descriptor, component });
        return () => {};
      },
    },
    effect: (callback) => {
      const disposer = callback();
      effects.push(typeof disposer);
      return () => {};
    },
  };

  client.apply(ctx);

  assert.equal(dictionaryCalls.length, 1);
  assert.deepEqual(slotCalls[0], { kind: 'inject', name: 'settings.section' });
  const registrationCall = slotCalls[1];
  assert.equal(registrationCall.kind, 'register');
  assert.deepEqual(
    {
      name: registrationCall.descriptor.name,
      id: registrationCall.descriptor.id,
      order: registrationCall.descriptor.order,
      locale: registrationCall.descriptor.locale,
    },
    { name: 'settings.section', id: 'flowus', order: 32, locale: NS },
  );
  assert.equal(registrationCall.descriptor.label(), 'FlowUs');
  assert.equal(typeof registrationCall.component, 'function');
  // The second inject declares the keyed tool-view slot; one registration per
  // FlowUs wire tool name, each carrying the dictionary namespace.
  assert.deepEqual(slotCalls[2], { kind: 'inject', name: 'tool.call.toolview' });
  const toolRegistrations = slotCalls.filter((call) => call.kind === 'register' && call.descriptor.name === 'tool.call.toolview');
  assert.equal(toolRegistrations.length, 46);
  assert.equal(FLOWUS_TOOL_NAMES.length, 46);
  const keys = toolRegistrations.map((call) => call.descriptor.key);
  assert.deepEqual(keys, FLOWUS_TOOL_KEYS);
  for (const call of toolRegistrations) {
    assert.equal(call.kind, 'register');
    assert.equal(call.descriptor.name, 'tool.call.toolview');
    assert.equal(call.descriptor.locale, NS);
    assert.equal(call.component, FlowusToolRow);
  }
  assert.ok(keys.includes('mcp__flowus__flowus_search_text'));
  assert.ok(keys.includes('mcp__flowus__flowus_trash_page'));
  // The composer page-scope chip is registered in the conversation input-left slot.
  const scopeInject = slotCalls.find((call) => call.kind === 'inject' && call.name === 'conversation.input.left');
  assert.ok(scopeInject, 'conversation.input.left is injected');
  const scopeRegistration = slotCalls.find((call) => call.kind === 'register' && call.descriptor.name === 'conversation.input.left');
  assert.ok(scopeRegistration, 'scope picker is registered');
  assert.equal(scopeRegistration.descriptor.id, 'flowus-scope');
  assert.equal(scopeRegistration.descriptor.locale, NS);
  assert.equal(scopeRegistration.component, FlowusScopePicker);
  assert.deepEqual(effects, ['function', 'function', 'function', 'function']);
});

test('toolRowModel renders a page result as a quiet summary with a rounded open pill', () => {
  const block = {
    kind: 'tool-result',
    name: 'mcp__flowus__flowus_get_page',
    content: [{ type: 'text', text: '{"object":"page"}' }],
    isError: false,
    meta: { v: 1, tool: 'flowus_get_page', kind: 'page', title: 'Weekly report', id: 'p-1', url: 'https://flowus.cn/p-1' },
  };
  const model = toolRowModel('result', block, 'mcp__flowus__flowus_get_page', t);
  assert.equal(model.state, 'done');
  assert.equal(model.title, 'FlowUs · get page');
  assert.equal(model.summary, 'Weekly report');
  assert.equal(model.summaryTone, 'normal');
  assert.deepEqual(model.buttons, [{ key: 'open', text: 'Open in FlowUs', url: 'https://flowus.cn/p-1', icon: 'external' }]);
  assert.equal(model.errorLine, null);
  assert.equal('raw' in model, false, 'raw payloads are not part of the row model');
  assert.equal('details' in model, false, 'ids and raw URLs are not shown as data rows');
});

test('toolRowModel renders a search result list with count, items and pagination', () => {
  const meta = {
    v: 1,
    tool: 'flowus_search_text',
    kind: 'search',
    count: 20,
    hasMore: true,
    items: [
      { object: 'page', id: 'a', title: 'Alpha', url: 'https://flowus.cn/a' },
      { object: 'page', id: 'b', title: 'Beta' },
      { object: 'page', id: 'c', title: 'Gamma' },
    ],
  };
  const model = toolRowModel('result', { kind: 'tool-result', content: [{ type: 'text', text: 'raw' }], isError: false, meta }, 'mcp__flowus__flowus_search_text', t);
  assert.equal(model.title, 'FlowUs · search text');
  assert.equal(model.summary, '20 result(s) · more on the server');
  assert.deepEqual(
    model.buttons.map((button) => [button.text, button.url || '', button.icon || '']),
    [
      ['Alpha', 'https://flowus.cn/a', 'external'],
      ['Beta', '', ''],
      ['Gamma', '', ''],
    ],
  );
});

test('toolRowModel falls back to arguments and content when metadata is absent or malformed', () => {
  const argsRaw = JSON.stringify({ query: 'weekly report', limit: 5 });
  const started = toolRowModel('start', { name: 'mcp__flowus__flowus_search_text', argsRaw }, 'mcp__flowus__flowus_search_text', t);
  assert.equal(started.state, 'running');
  assert.equal(started.title, 'FlowUs · search text');
  assert.equal(started.summary, 'weekly report');
  assert.equal(started.stateLabel, 'Running');
  assert.deepEqual(started.buttons, []);

  const malformed = toolRowModel(
    'result',
    { kind: 'tool-result', content: [{ type: 'text', text: 'Some text output' }], isError: false, meta: { v: 99, tool: 'x', kind: 'bogus' } },
    'mcp__flowus__flowus_fetch',
    t,
  );
  assert.equal(malformed.meta, undefined);
  assert.equal(malformed.state, 'done');
  assert.equal(malformed.title, 'FlowUs · fetch');
  assert.equal(malformed.summary, '', 'malformed metadata never falls back to raw output');
  assert.equal('raw' in malformed, false);

  const noArgs = toolRowModel('start', { name: 'x', argsRaw: '{"query": "partial' }, 'mcp__flowus__flowus_search_text', t);
  assert.equal(noArgs.target, undefined);
  assert.equal(noArgs.title, 'FlowUs · search text');
  assert.equal(noArgs.summary, '');
});

test('toolRowModel reports error and stopped states with a short line', () => {
  const error = toolRowModel(
    'result',
    { kind: 'tool-result', content: [{ type: 'text', text: 'permission denied:\nmore detail' }], isError: true, error: { name: 'Error', code: 'not_found' } },
    'mcp__flowus__flowus_trash_page',
    t,
  );
  assert.equal(error.state, 'error');
  assert.equal(error.errorLine, 'permission denied:');
  assert.equal(error.summary, 'permission denied:');
  assert.equal(error.summaryTone, 'error');
  assert.equal(error.stateLabel, 'Failed');

  const stopped = toolRowModel(
    'result',
    { kind: 'tool-result', content: [], isError: false, error: { name: 'AbortError', code: 'interrupted' } },
    'mcp__flowus__flowus_search_text',
    t,
  );
  assert.equal(stopped.state, 'stopped');
  assert.equal(stopped.stateLabel, 'Stopped');
  assert.equal(stopped.errorLine, null);
});

test('toolRowModel never carries raw output, even for a very long result', () => {
  const text = 'x'.repeat(7000);
  const model = toolRowModel('result', { kind: 'tool-result', content: [{ type: 'text', text }], isError: false }, 'mcp__flowus__flowus_get_page', t);
  assert.equal('raw' in model, false);
  assert.equal('rawTruncated' in model, false);
  assert.equal('rawOmitted' in model, false);
  assert.equal('showRaw' in model, false);
});

test('toolRowModel shows directory and workspace metadata', () => {
  const dir = toolRowModel(
    'result',
    { kind: 'tool-result', content: [], isError: false, meta: { v: 1, tool: 'flowus_list_workspace_directory', kind: 'workspace_directory', count: 4 } },
    'mcp__flowus__flowus_list_workspace_directory',
    t,
  );
  assert.equal(dir.summary, '4 entries');
  assert.deepEqual(dir.buttons, []);
  const space = toolRowModel(
    'result',
    { kind: 'tool-result', content: [], isError: false, meta: { v: 1, tool: 'flowus_get_space', kind: 'workspace', title: 'blksword', id: 'ws-1' } },
    'mcp__flowus__flowus_get_space',
    t,
  );
  assert.equal(space.summary, 'blksword');
  assert.deepEqual(space.buttons, [], 'workspace ids are not rendered as raw data');
});

test('normalizeMeta drops unsafe urls and keeps only whitelisted facts', () => {
  assert.equal(normalizeMeta(undefined), undefined);
  assert.equal(normalizeMeta([]), undefined);
  assert.equal(normalizeMeta({ v: 2, tool: 'x', kind: 'page' }), undefined);
  assert.equal(normalizeMeta({ v: 1, tool: '', kind: 'page' }), undefined);
  assert.equal(normalizeMeta({ v: 1, tool: 'x', kind: 'evil' }), undefined);

  const clean = normalizeMeta({
    v: 1,
    tool: 'flowus_get_page',
    kind: 'page',
    title: 'T'.repeat(300),
    id: 'I'.repeat(200),
    url: 'javascript:alert(1)',
    object: 'page',
    extra: 'dropped',
    items: [{ object: 'page', id: 'a', title: 'A', url: 'data:text/html,x', secret: 'nope' }, 'not-an-object'],
  });
  assert.equal(clean.url, undefined, 'a javascript url is removed');
  assert.equal(clean.title.length, 120);
  assert.equal(clean.id.length, 80);
  assert.equal(clean.extra, undefined);
  assert.equal(clean.items.length, 1);
  assert.equal(clean.items[0].url, undefined);
  assert.equal(clean.items[0].secret, undefined);
});

test('FlowusToolRow renders preparing, running, result, error and stop trees without hooks', () => {
  const render = (props) => FlowusToolRow({ t, ...props });
  const preparing = render({ phase: 'preparing', toolName: 'mcp__flowus__flowus_search_text', block: { name: 'mcp__flowus__flowus_search_text', args: {} } });
  assert.equal(preparing.props['data-flowus-tool'], 'search text');
  assert.equal(preparing.props['data-flowus-state'], 'running');
  assert.match(collectText(preparing).join('\n'), /Preparing…/u);

  const running = render({ phase: 'start', toolName: 'mcp__flowus__flowus_get_page', block: { name: 'mcp__flowus__flowus_get_page', argsRaw: '{"page_id":"p-1"}' } });
  const runningText = collectText(running).join('\n');
  assert.match(runningText, /FlowUs · get page/u);
  assert.doesNotMatch(runningText, /p-1/u, 'ids are not shown as row summaries');
  assert.match(runningText, /Running/u);

  const done = render({
    phase: 'result',
    toolName: 'mcp__flowus__flowus_search_text',
    block: {
      kind: 'tool-result',
      content: [{ type: 'text', text: 'raw body that must not be shown' }],
      isError: false,
      meta: { v: 1, tool: 'flowus_search_text', kind: 'search', count: 2, items: [{ id: 'a', title: 'Alpha', url: 'https://flowus.cn/a' }, { id: 'b', title: 'Beta' }] },
    },
  });
  const doneText = collectText(done).join('\n');
  assert.match(doneText, /FlowUs · search text/u);
  assert.match(doneText, /2 result\(s\)/u);
  assert.match(doneText, /Alpha/u);
  assert.match(doneText, /Beta/u);
  assert.doesNotMatch(doneText, /Raw output|raw body|原始输出/u, 'raw payloads are never rendered');
  // Only http(s) links become anchors, and they are DSH-style rounded pills.
  const anchors = [];
  const types = [];
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const child of node) walk(child); return; }
    if (typeof node.type === 'string') types.push(node.type);
    if (node.type === 'a') anchors.push({ href: node.props.href, radius: node.props.style.borderRadius });
    walk(node.props && node.props.children);
  };
  walk(done);
  assert.deepEqual(anchors, [{ href: 'https://flowus.cn/a', radius: '999px' }]);
  assert.equal(types.includes('details'), false);
  assert.equal(types.includes('pre'), false);

  const page = render({
    phase: 'result',
    toolName: 'mcp__flowus__flowus_get_page',
    block: {
      kind: 'tool-result',
      content: [{ type: 'text', text: '{"object":"page"}' }],
      isError: false,
      meta: { v: 1, tool: 'flowus_get_page', kind: 'page', title: 'Weekly report', id: 'p-1', url: 'https://flowus.cn/p-1' },
    },
  });
  const pageText = collectText(page).join('\n');
  assert.match(pageText, /FlowUs · get page/u);
  assert.match(pageText, /Weekly report/u);
  assert.match(pageText, /Open in FlowUs/u);
  assert.doesNotMatch(pageText, /p-1|\{"object":"page"\}/u, 'ids and raw payloads stay out of the row');
  const pageAnchors = [];
  const walkPage = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { for (const child of node) walkPage(child); return; }
    if (node.type === 'a') pageAnchors.push({ href: node.props.href, radius: node.props.style.borderRadius, text: collectText(node).join('') });
    walkPage(node.props && node.props.children);
  };
  walkPage(page);
  assert.deepEqual(pageAnchors, [{ href: 'https://flowus.cn/p-1', radius: '999px', text: 'Open in FlowUs' }]);

  const failed = render({
    phase: 'result',
    toolName: 'mcp__flowus__flowus_trash_page',
    block: { kind: 'tool-result', content: [{ type: 'text', text: 'permission denied' }], isError: true, error: { name: 'Error', code: 'denied' } },
  });
  assert.equal(failed.props['data-flowus-state'], 'error');
  assert.match(collectText(failed).join('\n'), /permission denied/u);

  const stopped = render({
    phase: 'result',
    toolName: 'mcp__flowus__flowus_search_text',
    block: { kind: 'tool-result', content: [], isError: false, error: { name: 'AbortError', code: 'interrupted' } },
  });
  assert.equal(stopped.props['data-flowus-state'], 'stopped');
  assert.match(collectText(stopped).join('\n'), /Stopped/u);

  // With no dictionary reader (missing t prop) the row still renders.
  const bare = FlowusToolRow({ phase: 'start', toolName: 'mcp__flowus__flowus_fetch', block: { argsRaw: '{"url":"https://flowus.cn/x"}' } });
  assert.equal(bare.props['data-flowus-state'], 'running');
});

test('FlowusScopePicker renders a compact composer chip with the scope label', () => {
  const chip = FlowusScopePicker({ t, sessionId: 'session-1' });
  assert.equal(chip.type, 'button');
  assert.equal(chip.props['aria-haspopup'], 'dialog');
  assert.equal(chip.props['aria-expanded'], false);
  assert.match(collectText(chip).join(''), /FlowUs pages · none/u);
  assert.equal(chip.props.title, 'FlowUs pages visible in this conversation');
});

test('toolActionLabel strips the FlowUs prefix and namespace', () => {
  assert.equal(toolActionLabel('mcp__flowus__flowus_search_text'), 'search text');
  assert.equal(toolActionLabel('mcp__flowus__flowus_get_page_property'), 'get page property');
  assert.equal(toolActionLabel('flowus_trash_page'), 'trash page');
  assert.equal(toolActionLabel('custom_tool'), 'custom tool');
  assert.equal(toolActionLabel(''), 'tool');
});
