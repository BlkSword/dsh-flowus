/**
 * Loads the plugin into a real cordis context with stand-in services.
 *
 * This is the pre-install gate: it proves the module shape the loader expects
 * (named `name`/`inject`/`Config`/`apply`), that the config schema validates
 * and applies defaults, that `apply` registers `/flowus` and a system-prompt
 * section, that every command path answers sensibly while unauthorized, and
 * that disposal releases the registrations. No network is touched: with no
 * stored token the startup sync stops before it opens a connection.
 */

import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Context } from '@deepseek-ai/cordis';
import * as plugin from '../lib/index.js';

/** Minimal stand-ins for the harness services the plugin registers against. */
function fakeHarness() {
  const ctx = new Context();
  const tools = new Map();
  const commands = new Map();
  const sections = [];
  const skills = new Map();
  const resources = new Map();
  const routes = [];
  ctx.provide('tools', {
    register: (definition) => {
      if (tools.has(definition.name)) throw new Error(`duplicate tool ${definition.name}`);
      tools.set(definition.name, definition);
      return () => tools.delete(definition.name);
    },
    get: (name) => tools.get(name),
  });
  ctx.provide('commands', {
    register: (definition) => {
      commands.set(definition.name, definition);
      return () => commands.delete(definition.name);
    },
  });
  ctx.provide('systemPrompt', {
    section: (section) => {
      sections.push(section);
      return () => sections.splice(sections.indexOf(section), 1);
    },
    getSectionOrder: (name) => (name === 'MCP_SERVERS' ? 3100 : 0),
  });
  ctx.provide('skills', {
    register: (skill) => {
      skills.set(skill.name, skill);
      return () => skills.delete(skill.name);
    },
  });
  // DSH 0.3.0's shared MCP resource surface: one provider per server name.
  ctx.provide('mcpResources', {
    register: (server, provider) => {
      if (resources.has(server)) throw new Error(`duplicate MCP resource server ${server}`);
      resources.set(server, provider);
      return () => resources.delete(server);
    },
  });
  ctx.provide('webServer', {
    register: (route) => {
      if (routes.some((entry) => entry.kind === route.kind && entry.path === route.path)) {
        throw new Error(`duplicate route ${route.kind} ${route.path}`);
      }
      routes.push(route);
      return () => { const index = routes.indexOf(route); if (index >= 0) routes.splice(index, 1); };
    },
  });
  ctx.provide('connection', { requestRejection: () => undefined });
  return { ctx, tools, commands, sections, skills, resources, routes };
}

/** @returns {Promise<{ ctx: Context, tools: Map<string, any>, commands: Map<string, any>, sections: any[], statePath: string }>} */
async function boot(overrides = {}) {
  const statePath = join(await mkdtemp(join(tmpdir(), 'dsh-flowus-apply-')), 'oauth.json');
  const harness = fakeHarness();
  const config = plugin.Config({ statePath, ...overrides });
  const fiber = await harness.ctx.plugin({ name: plugin.name, inject: plugin.inject, Config: plugin.Config, apply: plugin.apply }, config);
  return { ...harness, statePath, dispose: () => fiber.dispose() };
}

/** @param {any} commands @param {string} rawInput */
const run = (commands, rawInput) =>
  commands.get('flowus').handler({ rawInput, signal: new AbortController().signal, attachments: [] });

test('the module exposes the loader-visible named exports', () => {
  assert.equal(plugin.name, 'flowus');
  assert.deepEqual(plugin.inject, ['tools']);
  assert.equal(typeof plugin.apply, 'function');
  assert.equal(typeof plugin.Config, 'function');
});

test('the config schema applies defaults and rejects invalid values', () => {
  const defaults = plugin.Config({});
  assert.equal(defaults.serverUrl, 'https://mcp.flowus.cn/message');
  assert.equal(defaults.serverName, 'flowus');
  assert.equal(defaults.scope, 'all');
  assert.equal(defaults.autoConnect, true);
  assert.equal(defaults.failOnStartupError, false);
  assert.equal(defaults.callbackPort, 42813);
  assert.equal(defaults.callbackPath, '/callback');
  assert.equal(defaults.toolCallTimeoutMs, 60_000);
  assert.equal(defaults.promptSection, true);
  assert.equal(defaults.maxResultChars, 32_000);
  assert.equal(defaults.deferToolLoading, false);
  assert.equal(defaults.maxInstructionChars, 32_000);
  assert.equal(defaults.maxTools, 128);
  assert.deepEqual(defaults.disabledTools, []);
  assert.equal(defaults.publishSkill, true);
  // Write guardrails default off; the upload channel has its own bounds.
  assert.equal(defaults.readOnly, false);
  assert.equal(defaults.writeApproval, 'off');
  assert.deepEqual(defaults.dangerousTools, ['*update*', '*mutate*', '*edit*', '*move*', '*trash*', '*restore*']);
  assert.equal(defaults.uploadMaxBytes, 20 * 1024 * 1024);
  assert.equal(defaults.uploadTimeoutMs, 120_000);
  assert.equal(defaults.publishResources, true);
  assert.equal(plugin.Config({ publishResources: false }).publishResources, false);
  assert.equal(plugin.Config({ writeApproval: 'dangerous' }).writeApproval, 'dangerous');
  assert.equal(plugin.Config({ writeApproval: 'all' }).writeApproval, 'all');
  assert.equal(plugin.Config({ readOnly: true }).readOnly, true);
  assert.throws(() => plugin.Config({ writeApproval: 'always' }));
  assert.throws(() => plugin.Config({ uploadMaxBytes: 0 }));
  assert.throws(() => plugin.Config({ uploadTimeoutMs: 500 }));
  assert.throws(() => plugin.Config({ serverName: 'not a namespace' }));
  assert.throws(() => plugin.Config({ disabledTools: 'flowus_delete_page' }));
  assert.throws(() => plugin.Config({ callbackPort: 70_000 }));
  // RFC 8252 §7.3: the OAuth redirect may only be loopback.
  assert.throws(() => plugin.Config({ callbackHost: '0.0.0.0' }));
  assert.equal(plugin.Config({ callbackHost: '::1' }).callbackHost, '::1');
});

test('apply registers /flowus and a system-prompt section without publishing tools', async () => {
  const { tools, commands, sections, dispose } = await boot();
  try {
    assert.ok(commands.has('flowus'), 'the /flowus command is registered');
    assert.equal(tools.size, 0, 'no tools before authorization');
    assert.equal(sections.length, 1);
    assert.equal(sections[0].name, 'flowus:flowus');
    assert.equal(sections[0].order, 3100);
    assert.equal(sections[0].interpolate, false);
    const text = sections[0].text();
    assert.match(text, /not connected/u);
    assert.match(text, /\/flowus login/u);
  } finally {
    await dispose();
  }
});

test('scope routes are registered and persist per-session selections', async () => {
  const { routes, statePath, dispose } = await boot();
  try {
    const scopeRoutes = routes.filter((route) => route.path.startsWith('/flowus/api/scope'));
    assert.equal(scopeRoutes.length, 3);
    const exchange = (method, url, body) => {
      const chunks = [];
      const res = { statusCode: undefined, headers: {}, setHeader(name, value) { this.headers[name.toLowerCase()] = value; }, end(value) { if (value !== undefined) chunks.push(String(value)); } };
      const req = { method, url, resume() {}, async *[Symbol.asyncIterator]() { if (body !== undefined) yield Buffer.from(JSON.stringify(body)); } };
      return { req, res, body: () => (chunks.length === 0 ? undefined : JSON.parse(chunks.join(''))) };
    };
    const set = exchange('POST', '/flowus/api/scope/set', { sessionId: 'session-a', pages: [{ id: 'page-1', title: 'Page one' }] });
    await scopeRoutes[1].handler(set.req, set.res);
    assert.equal(set.res.statusCode, 200);
    assert.deepEqual(set.body(), { ok: true, snapshot: { sessionId: 'session-a', selected: [{ id: 'page-1', title: 'Page one' }] } });
    const get = exchange('GET', '/flowus/api/scope?sessionId=session-a');
    await scopeRoutes[0].handler(get.req, get.res);
    assert.deepEqual(get.body().snapshot.selected, [{ id: 'page-1', title: 'Page one' }]);
    const stored = JSON.parse(await readFile(join(statePath, '..', 'scopes.json'), 'utf8'));
    assert.deepEqual(stored.sessions['session-a'].pages, [{ id: 'page-1', title: 'Page one' }]);
    const clear = exchange('POST', '/flowus/api/scope/clear', { sessionId: 'session-a' });
    await scopeRoutes[2].handler(clear.req, clear.res);
    assert.deepEqual(clear.body().snapshot.selected, []);
    const after = exchange('GET', '/flowus/api/scope?sessionId=session-a');
    await scopeRoutes[0].handler(after.req, after.res);
    assert.deepEqual(after.body().snapshot.selected, []);
  } finally {
    await dispose();
  }
  assert.equal(routes.length, 0, 'unloading the plugin withdraws every route');
});
test('the shipped FlowUs skills are registered and released with the plugin', async () => {
  const { skills, dispose } = await boot();
  try {
    assert.deepEqual([...skills.keys()], ['flowus', 'flowus-weekly-report', 'flowus-meeting-notes', 'flowus-trash-restore']);
    const skill = skills.get('flowus');
    assert.equal(skill.source, 'bundled');
    assert.match(skill.description, /FlowUs/u);
    assert.match(skill.content, /# FlowUs workspace/u);
    for (const id of ['flowus-weekly-report', 'flowus-meeting-notes', 'flowus-trash-restore']) {
      assert.equal(skills.get(id).source, 'bundled', id);
      assert.ok(skills.get(id).content.length > 100, id);
    }
  } finally {
    await dispose();
  }
  assert.equal(skills.size, 0, 'unloading the plugin withdraws every skill');
});

test('the MCP resource provider is registered under the server name and released with the plugin', async () => {
  const { resources, dispose } = await boot();
  try {
    assert.deepEqual([...resources.keys()], ['flowus']);
    const provider = resources.get('flowus');
    assert.equal(typeof provider.request, 'function');
    // The provider resolves the current session per call: while disconnected it
    // reports a reconnection instruction instead of throwing at registration.
    await assert.rejects(() => provider.request({ method: 'resources/list' }, {}), /not connected/u);
  } finally {
    await dispose();
  }
  assert.equal(resources.size, 0, 'unloading the plugin withdraws the provider');
});

test('publishResources: false registers no resource provider', async () => {
  const { resources, dispose } = await boot({ publishResources: false });
  try {
    assert.equal(resources.size, 0);
  } finally {
    await dispose();
  }
});

test('publishSkill: false registers no skill', async () => {
  const { skills, dispose } = await boot({ publishSkill: false });
  try {
    assert.equal(skills.size, 0);
  } finally {
    await dispose();
  }
});

test('the command surface answers help, status and misuse without a connection', async () => {
  const { commands, dispose } = await boot();
  try {
    const help = await run(commands, 'help');
    assert.equal(help.kind, 'success');
    assert.match(help.text, /Usage: \/flowus/u);

    const misuse = await run(commands, 'login now');
    assert.equal(misuse.kind, 'error');
    assert.match(misuse.text, /takes no arguments/u);
    assert.match(misuse.text, /Usage: \/flowus/u);

    const status = await run(commands, '');
    assert.equal(status.kind, 'success');
    assert.match(status.text, /未授权/u);
    assert.match(status.text, /https:\/\/mcp\.flowus\.cn\/message/u);

    const call = await run(commands, 'call search {"query":"x"}');
    assert.equal(call.kind, 'error');
    assert.match(call.text, /未连接|login/u);

    const tools = await run(commands, 'tools');
    assert.equal(tools.kind, 'success');
    assert.match(tools.text, /没有已注册/u);

    const upload = await run(commands, 'upload page-1');
    assert.equal(upload.kind, 'error');
    assert.match(upload.text, /未连接|login/u);

    const uploadNoId = await run(commands, 'upload');
    assert.equal(uploadNoId.kind, 'error');
    assert.match(uploadNoId.text, /upload needs a target page id/u);

    const prompt = await run(commands, 'prompt');
    assert.equal(prompt.kind, 'error');
    assert.match(prompt.text, /未连接|login/u);

    const reload = await run(commands, 'reload');
    assert.equal(reload.kind, 'error');
    assert.match(reload.text, /not authorized yet|login/iu);
  } finally {
    await dispose();
  }
});

test('attachments are accepted only by the upload verb', async () => {
  const { commands, dispose } = await boot();
  try {
    const attachment = [{ type: 'file', attachment: { attachmentId: 'a'.repeat(64), name: 'note.txt', bytes: 4 } }];
    const rejected = await commands.get('flowus').handler({
      rawInput: 'status',
      signal: new AbortController().signal,
      attachments: attachment,
    });
    assert.equal(rejected.kind, 'error');
    assert.match(rejected.text, /附件只能用于/u);
    assert.match(rejected.text, /upload/u);
  } finally {
    await dispose();
  }
});

test('status shows the effective write policy and readOnly blocks direct writes', async () => {
  const { commands, dispose } = await boot({ readOnly: true });
  try {
    const status = await run(commands, '');
    assert.equal(status.kind, 'success');
    assert.match(status.text, /写入策略: 只读/u);
    assert.match(status.text, /MCP Resources: 服务器未声明 resources 能力/u);
    const help = await run(commands, 'help');
    assert.match(help.text, /upload <page_id>/u);
    assert.match(help.text, /prompt \[name\]/u);
  } finally {
    await dispose();
  }
});

test('logout rewrites the state file and keeps the client registration', async () => {
  const { commands, statePath, dispose } = await boot();
  try {
    await writeFile(
      statePath,
      JSON.stringify({
        clientInformation: { client_id: 'abc', issuer: 'https://mcp.flowus.cn' },
        tokens: { access_token: 'a', token_type: 'Bearer', refresh_token: 'r' },
        codeVerifier: 'v',
      }),
    );
    const result = await run(commands, 'logout');
    assert.equal(result.kind, 'success');
    const state = JSON.parse(await readFile(statePath, 'utf8'));
    assert.equal(state.tokens, undefined);
    assert.equal(state.codeVerifier, undefined);
    assert.equal(state.clientInformation.client_id, 'abc');
  } finally {
    await dispose();
  }
});

test('promptSection: false registers no section', async () => {
  const { sections, dispose } = await boot({ promptSection: false });
  try {
    assert.equal(sections.length, 0);
  } finally {
    await dispose();
  }
});

test('credentials issued for another resource are refused, never presented', async () => {
  const { commands, statePath, dispose } = await boot({ serverUrl: 'https://someone-else.example/message' });
  try {
    await writeFile(
      statePath,
      JSON.stringify({
        clientInformation: { client_id: 'abc', issuer: 'https://mcp.flowus.cn' },
        tokens: { access_token: 'a', token_type: 'Bearer', refresh_token: 'r', issuer: 'https://mcp.flowus.cn' },
        resourceUrl: 'https://mcp.flowus.cn/message',
      }),
    );
    const result = await run(commands, 'reload');
    assert.equal(result.kind, 'error');
    assert.match(result.text, /belong to https:\/\/mcp\.flowus\.cn\/message/u);
    assert.match(result.text, /someone-else\.example/u);
    assert.match(result.text, /logout/u);
  } finally {
    await dispose();
  }
});

test('credentials for the configured resource pass the binding check', async () => {
  // A closed loopback port makes the connect fail fast without any network.
  const { commands, statePath, dispose } = await boot({ serverUrl: 'http://127.0.0.1:9/message' });
  try {
    await writeFile(
      statePath,
      JSON.stringify({
        tokens: { access_token: 'a', token_type: 'Bearer', refresh_token: 'r' },
        resourceUrl: 'http://127.0.0.1:9/message/',
      }),
    );
    const result = await run(commands, 'reload');
    assert.equal(result.kind, 'error', 'the connection itself fails');
    assert.doesNotMatch(result.text, /belong to/u);
  } finally {
    await dispose();
  }
});

test('disposal releases the registrations', async () => {
  const { commands, sections, dispose } = await boot();
  await dispose();
  assert.equal(commands.size, 0);
  assert.equal(sections.length, 0);
});

test('a transient transport failure is reported as temporary and sanitized', async () => {
  // A closed loopback port fails fast with ECONNREFUSED, which is transient.
  const { commands, statePath, dispose } = await boot({ serverUrl: 'http://127.0.0.1:9/message' });
  try {
    await writeFile(
      statePath,
      JSON.stringify({
        tokens: { access_token: 'a', token_type: 'Bearer', refresh_token: 'r' },
        resourceUrl: 'http://127.0.0.1:9/message',
      }),
    );
    const reload = await run(commands, 'reload');
    assert.equal(reload.kind, 'error');
    assert.match(reload.text, /暂时性/u, 'the command says the plugin retries on its own');
    assert.doesNotMatch(reload.text, /[<>]/u, 'no markup reaches the command output');

    const status = await run(commands, '');
    const errorLine = status.text.split('\n').find((line) => line.includes('最近错误')) ?? '';
    assert.match(errorLine, /暂时性，插件会自动重试/u);
    assert.doesNotMatch(errorLine, /[<>]/u);
  } finally {
    await dispose();
  }
});
