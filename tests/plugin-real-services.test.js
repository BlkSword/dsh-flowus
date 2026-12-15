/**
 * Integration test against the REAL harness services.
 *
 * Unlike `plugin-apply.test.js` (which uses stand-ins), this loads the shipped
 * `ToolRuntime`, `CommandRuntime` and `SystemPrompt` into a bare cordis
 * context and drives actual registrations through them:
 *
 * - `/flowus` really lands in the command registry and is listed there;
 * - the prompt section really survives a real prompt assembly;
 * - a bridged FlowUs tool really registers on the real tool registry, exposes
 *   its JSON Schema to the model, and executes through the full pipeline
 *   (argument validation, output-contract validation, content rendering).
 *
 * No network: the plugin is activated with `autoConnect: false`.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mkdtemp } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { Context } from '@deepseek-ai/cordis';
import CommandRuntime from '@deepseek-ai/dsh-commands';
import SystemPrompt from '@deepseek-ai/dsh-system-prompt';
import ToolRuntime from '@deepseek-ai/dsh-tools';
import * as plugin from '../lib/index.js';
import { buildFlowusToolDefinitions } from '../lib/tool-bridge.js';

/**
 * The host's native tool executor, when this release ships one as a plugin.
 *
 * From 0.2.2 on, `tools.execute()` and `systemPrompt.assemble()` both resolve an
 * executor and refuse to run without one, so a bare `ToolRuntime` composition
 * is no longer enough. Earlier releases carried the executor inside the runtime
 * and expose no such package; the import therefore stays optional and the boot
 * below simply skips it there.
 */
// 0.3.0 renamed the native root plugin to `@deepseek-ai/dsh-tool-registry-native`;
// 0.2.2 ships the executor under the older name. Pick by the installed
// `dsh-tools` contract rather than by which import happens to resolve, so a
// stale link from another runtime in a developer checkout cannot pair a 0.3.0
// root registry with 0.2.x tools (which then never installs an executor).
const toolsVersion = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve('@deepseek-ai/dsh-tools/package.json'), 'utf8'),
).version;
const usesRootRegistry = !/^0\.[0-2]\./u.test(toolsVersion);
const nativeRuntime = usesRootRegistry
  ? await import('@deepseek-ai/dsh-tool-registry-native').catch(() => undefined)
  : await import('@deepseek-ai/dsh-tool-executor-native').catch(() => undefined);

/**
 * Run one call through whichever dispatch contract this release exposes.
 *
 * 0.2.2 replaced the single-call `execute({ callId, name, arguments })` with a
 * batch contract (`execute({ calls })` answering one outcome per call), and the
 * two cannot be told apart by shape alone. The presence of `setExecutor` is the
 * reliable marker: it arrived with the executor seam that the batch contract
 * belongs to.
 * @param {any} ctx - the composition.
 * @param {{ callId: string, name: string, args: Record<string, unknown> }} call
 * @returns {Promise<{ isError: boolean, content: any[] }>}
 */
async function executeOne(ctx, { callId, name, args }) {
  const signal = new AbortController().signal;
  // 0.2.2 exposed `setExecutor`; 0.3.0 replaced it with root registries and
  // `setRoot`. Both take the batch contract; earlier releases only offered the
  // single-call one, and neither marker exists there.
  if (typeof ctx.tools.setExecutor === 'function' || typeof ctx.tools.setRoot === 'function') {
    const batch = await ctx.tools.execute({
      calls: [{ type: 'tool-call', id: callId, name, arguments: JSON.stringify(args) }],
      signal,
    });
    const settled = batch.results[0];
    return { isError: settled.result.isError === true, content: settled.result.content };
  }
  const result = await ctx.tools.execute({ callId, name, arguments: args, signal });
  return { isError: result.isError === true, content: result.content };
}

/**
 * Read one model-facing tool schema.
 *
 * Up to 0.2.2, `ctx.tools.schemas()` projected the registry's definitions.
 * 0.3.0 removed that method (and `definitions()`): `ctx.tools.getAll()` now
 * returns the definitions themselves, whose `parameters`, `description`, and
 * `deferLoading` are the model-facing fields the test checks.
 * @param {any} ctx
 * @param {string} name
 * @returns {any}
 */
function modelSchema(ctx, name) {
  if (typeof ctx.tools.schemas === 'function') return ctx.tools.schemas().find((entry) => entry.name === name);
  return ctx.tools.getAll().find((entry) => entry.name === name);
}

/** Boot a real harness service triple (plus the host tool root) and the plugin. */
async function boot() {
  const ctx = new Context();
  // From 0.3.0, SystemPrompt injects `sessionProjections` (its admission state
  // store) and ToolRuntime injects `systemPrompt`; without that service the
  // whole chain never activates. The plugin only consumes the section registry,
  // so a tiny stand-in keeps this test about the plugin, not session storage.
  ctx.provide('sessionProjections', { register: async () => ({ stateOf: () => undefined }) });
  const fibers = [await ctx.plugin(ToolRuntime)];
  if (nativeRuntime !== undefined) fibers.push(await ctx.plugin(nativeRuntime));
  for (const service of [CommandRuntime, SystemPrompt]) fibers.push(await ctx.plugin(service));
  const statePath = join(await mkdtemp(join(tmpdir(), 'dsh-flowus-real-')), 'oauth.json');
  fibers.push(
    await ctx.plugin(
      { name: plugin.name, inject: plugin.inject, Config: plugin.Config, apply: plugin.apply },
      plugin.Config({ statePath, autoConnect: false }),
    ),
  );
  return {
    ctx,
    dispose: async () => {
      for (const fiber of fibers.reverse()) await fiber.dispose();
    },
  };
}

test('the real command registry carries /flowus with its descriptor', async () => {
  const { ctx, dispose } = await boot();
  try {
    const agent = /** @type {any} */ ({});
    const found = ctx.commands.find(agent, 'flowus');
    assert.ok(found, 'the command resolves');
    assert.equal(found.name, 'flowus');
    assert.match(found.description, /FlowUs/u);
    assert.match(found.input.hint, /login/u);
    const listed = ctx.commands.list(agent).map((descriptor) => descriptor.name);
    assert.ok(listed.includes('flowus'), `listed: ${listed.join(', ')}`);

    const text = (await found.handler({ rawInput: 'help', signal: new AbortController().signal, attachments: [] })).text;
    assert.match(text, /Usage: \/flowus/u);
  } finally {
    await dispose();
  }
});

test('the real prompt assembly includes the FlowUs section', async () => {
  const { ctx, dispose } = await boot();
  try {
    const assembly = await ctx.systemPrompt.assemble();
    const section = assembly.sections.find((entry) => entry.name === 'flowus:flowus');
    assert.ok(section, `sections: ${assembly.sections.map((entry) => entry.name).join(', ')}`);
    assert.match(section.text, /FlowUs/u);
    assert.match(section.text, /\/flowus login/u);
    assert.equal(section.interpolate, false);
  } finally {
    await dispose();
  }
});

test('a bridged tool registers on the real registry and executes end to end', async () => {
  const { ctx, dispose } = await boot();
  try {
    const calls = [];
    const [built] = buildFlowusToolDefinitions({
      serverName: 'flowus',
      toolCallTimeoutMs: 5_000,
      tools: [
        {
          name: 'search_pages',
          description: 'Search FlowUs pages',
          inputSchema: {
            type: 'object',
            properties: { query: { type: 'string', description: 'search text' }, limit: { type: 'integer' } },
            required: ['query'],
          },
          annotations: { readOnlyHint: true },
        },
      ],
      callTool: async (rawName, args) => {
        calls.push({ rawName, args });
        return { text: `found 2 pages for ${args.query}`, blocks: [{ type: 'text', text: 'x' }], isError: false };
      },
    });

    const unregister = ctx.tools.register(built.definition);
    try {
      // The model-facing schema is the compiled parameter schema under the public name.
      const schema = modelSchema(ctx, 'mcp__flowus__search_pages');
      assert.ok(schema, 'the tool is visible to the model');
      assert.deepEqual(schema.parameters.required, ['query']);
      assert.equal(schema.parameters.properties.query.type, 'string');
      assert.match(schema.description, /Search FlowUs pages/u);
      assert.equal(schema.deferLoading, undefined, 'eager by default');
      assert.equal(typeof ctx.tools.get('mcp__flowus__search_pages').presentCall, 'function', 'the call card is registered');

      const result = await executeOne(ctx, { callId: 'call-1', name: 'mcp__flowus__search_pages', args: { query: 'weekly' } });
      assert.equal(result.isError, false);
      assert.deepEqual(calls, [{ rawName: 'search_pages', args: { query: 'weekly' } }]);
      assert.deepEqual(result.content, [{ type: 'text', text: 'found 2 pages for weekly' }]);

      // Invalid arguments are rejected by the registry before the body runs.
      const invalid = await executeOne(ctx, { callId: 'call-2', name: 'mcp__flowus__search_pages', args: {} });
      assert.equal(invalid.isError, true);
      assert.deepEqual(calls.length, 1, 'the tool body never ran with invalid arguments');
    } finally {
      unregister();
    }
    assert.equal(ctx.tools.get('mcp__flowus__search_pages'), undefined, 'unregistered on disposal');
  } finally {
    await dispose();
  }
});

test('a deferred generation reaches the model-facing schema as deferred', async () => {
  const { ctx, dispose } = await boot();
  try {
    const [built] = buildFlowusToolDefinitions({
      serverName: 'flowus',
      toolCallTimeoutMs: 5_000,
      deferLoading: true,
      tools: [{ name: 'search_pages', description: 'Search FlowUs pages', inputSchema: { type: 'object' }, annotations: { readOnlyHint: true } }],
      callTool: async () => ({ text: '', blocks: [], isError: false }),
    });
    const unregister = ctx.tools.register(built.definition);
    try {
      const schema = modelSchema(ctx, 'mcp__flowus__search_pages');
      assert.equal(schema.deferLoading, true);
    } finally {
      unregister();
    }
  } finally {
    await dispose();
  }
});

test('a FlowUs error result surfaces as an error through the real pipeline', async () => {
  const { ctx, dispose } = await boot();
  try {
    const [built] = buildFlowusToolDefinitions({
      serverName: 'flowus',
      toolCallTimeoutMs: 5_000,
      tools: [{ name: 'readonly_probe', description: 'probe', inputSchema: { type: 'object' } }],
      callTool: async () => ({ text: 'permission denied by FlowUs', blocks: [], isError: true }),
    });
    const unregister = ctx.tools.register(built.definition);
    try {
      const result = await executeOne(ctx, { callId: 'call-3', name: 'mcp__flowus__readonly_probe', args: {} });
      assert.equal(result.isError, true);
      assert.match(result.content.map((block) => block.text).join('\n'), /permission denied/u);
    } finally {
      unregister();
    }
  } finally {
    await dispose();
  }
});
