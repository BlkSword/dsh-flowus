/**
 * Bridge MCP tool definitions onto the harness tool registry.
 *
 * MCP publishes raw JSON Schema; the harness `defineTool` API takes its own
 * authoring DSL. {@link convertJsonSchemaToValueSpec} lowers the portable
 * subset (single `type`, `properties`/`required`/`additionalProperties`,
 * `items`, scalar `enum`/`const`, `oneOf`) and falls back to the
 * unconstrained `{ type: 'json' }` node for anything it cannot represent, so an
 * exotic upstream schema degrades to "accept any JSON" instead of failing the
 * whole tool set.
 *
 * @module dsh-flowus/tool-bridge
 */

import { defineTool } from '@deepseek-ai/dsh-tools';
import { describeFailure } from './mcp-session.js';
import { DEFAULT_MAX_TEXT_CHARS, capText } from './text-bound.js';
import { publicToolName } from './tool-names.js';

/** Keys copied verbatim onto a value-schema node. */
const ANNOTATION_KEYS = ['description', 'title', 'default', 'examples'];

/**
 * Copy author-facing annotations onto a converted node.
 * @param {Record<string, unknown>} target
 * @param {Record<string, unknown>} source
 * @returns {Record<string, unknown>}
 */
function withAnnotations(target, source) {
  for (const key of ANNOTATION_KEYS) {
    if (source[key] !== undefined) target[key] = source[key];
  }
  return target;
}

/**
 * Whether a value is a JSON Schema scalar acceptable for `enum`/`const`.
 * @param {unknown} value
 * @returns {boolean}
 */
function isScalar(value) {
  return value === null || ['string', 'number', 'boolean'].includes(typeof value);
}

/**
 * Convert one MCP JSON Schema node into the harness value-schema DSL.
 * @param {unknown} node - a JSON Schema node (may be `undefined`).
 * @returns {Record<string, unknown>} a `ValueSchemaSpec`; `{ type: 'json' }` when unsupported.
 */
export function convertJsonSchemaToValueSpec(node) {
  if (node === undefined || node === null || typeof node !== 'object' || Array.isArray(node)) return { type: 'json' };
  const schema = /** @type {Record<string, unknown>} */ (node);

  if (Array.isArray(schema.oneOf)) {
    const branches = schema.oneOf.map((branch) => convertJsonSchemaToValueSpec(branch));
    if (branches.length >= 2) return withAnnotations({ type: 'oneOf', oneOf: branches }, schema);
    if (branches.length === 1) return branches[0];
    return { type: 'json' };
  }

  if (schema.const !== undefined) {
    if (typeof schema.const === 'string') return withAnnotations({ type: 'string', const: schema.const }, schema);
    if (typeof schema.const === 'number') {
      const spec = Number.isInteger(schema.const)
        ? { type: 'integer', const: schema.const }
        : { type: 'number', const: schema.const };
      return withAnnotations(spec, schema);
    }
    if (typeof schema.const === 'boolean') return withAnnotations({ type: 'boolean', const: schema.const }, schema);
    if (schema.const === null) return withAnnotations({ type: 'null', const: null }, schema);
    return { type: 'json' };
  }

  const type = typeof schema.type === 'string' ? schema.type : undefined;

  if (type === 'string' || type === 'number' || type === 'integer' || type === 'boolean' || type === 'null') {
    /** @type {Record<string, unknown>} */
    const spec = { type };
    if (Array.isArray(schema.enum)) {
      const allowed = schema.enum.filter(isScalar);
      const homogeneous = allowed.every((entry) =>
        type === 'null' ? entry === null : typeof entry === type || (type === 'integer' && typeof entry === 'number' && Number.isInteger(entry)),
      );
      if (allowed.length === schema.enum.length && homogeneous) spec.enum = allowed;
    }
    return withAnnotations(spec, schema);
  }

  if (type === 'array') {
    /** @type {Record<string, unknown>} */
    const spec = { type: 'array' };
    if (schema.items !== undefined) spec.items = convertJsonSchemaToValueSpec(schema.items);
    return withAnnotations(spec, schema);
  }

  if (type === 'object' || (type === undefined && (schema.properties !== undefined || schema.required !== undefined))) {
    const required = Array.isArray(schema.required) ? schema.required.filter((entry) => typeof entry === 'string') : [];
    /** @type {Record<string, unknown>} */
    const properties = {};
    const declared = schema.properties && typeof schema.properties === 'object' && !Array.isArray(schema.properties)
      ? /** @type {Record<string, unknown>} */ (schema.properties)
      : {};
    for (const [key, child] of Object.entries(declared)) {
      const converted = convertJsonSchemaToValueSpec(child);
      properties[key] = required.includes(key) ? { ...converted, required: true } : converted;
    }
    return withAnnotations(
      { type: 'object', properties, additionalProperties: schema.additionalProperties !== false },
      schema,
    );
  }

  return { type: 'json' };
}

/**
 * Convert an MCP `inputSchema` into the harness per-property parameter spec.
 * @param {unknown} inputSchema
 * @returns {Record<string, unknown>} implicit open object root properties.
 */
export function buildParameterSpec(inputSchema) {
  if (!inputSchema || typeof inputSchema !== 'object' || Array.isArray(inputSchema)) return {};
  const converted = convertJsonSchemaToValueSpec(inputSchema);
  const properties = converted?.type === 'object' ? converted.properties : undefined;
  return properties && typeof properties === 'object' ? /** @type {Record<string, unknown>} */ (properties) : {};
}

/** Canonical output schema shared by every bridged FlowUs tool. */
export const CALL_RESULT_OUTPUT_SCHEMA = Object.freeze({
  type: 'object',
  properties: {
    text: { type: 'string', description: 'Text projection of the FlowUs tool result.', required: true },
    blocks: { type: 'array', description: 'Raw MCP content blocks returned by the server.', required: true },
    structuredContent: { type: 'json', description: 'MCP structuredContent, when the server provides it.' },
    isError: { type: 'boolean', description: 'Whether the server flagged the result as an error.', required: true },
  },
  additionalProperties: false,
});

/**
 * Render one canonical FlowUs tool value for the model.
 *
 * The session already bounds the text projection; this bound covers the
 * structured content, which is rendered here as JSON and would otherwise carry
 * a whole database query into the context window.
 * @param {{ text: string, structuredContent?: unknown, isError: boolean }} value
 * @param {number} [maxChars]
 * @returns {Array<{ type: 'text', text: string }>}
 */
export function renderCallResult(value, maxChars = DEFAULT_MAX_TEXT_CHARS) {
  /** @type {Array<{ type: 'text', text: string }>} */
  const blocks = [];
  const text = typeof value?.text === 'string' ? value.text : '';
  if (text.length > 0) blocks.push({ type: 'text', text: capText(text, maxChars) });
  if (value?.structuredContent !== undefined) {
    const json = capText(JSON.stringify(value.structuredContent, null, 2), maxChars);
    blocks.push({ type: 'text', text: `${text.length > 0 ? '\n\n' : ''}${json}` });
  }
  if (blocks.length === 0) blocks.push({ type: 'text', text: '(FlowUs returned no content)' });
  return blocks;
}

/** Contract version for {@link buildPresentationMeta}. */
const PRESENTATION_META_VERSION = 1;

/** Ceiling for the serialized JSON of one presentation meta, in characters. */
const PRESENTATION_META_MAX_CHARS = 1_500;

/** Ceiling for parsing a text projection as JSON; large schemas exceed it. */
const PRESENTATION_TEXT_JSON_MAX_CHARS = 300_000;

/** Caps on the individual facts copied into a meta. */
const PRESENTATION_TITLE_MAX_CHARS = 120;
const PRESENTATION_ID_MAX_CHARS = 80;
const PRESENTATION_URL_MAX_CHARS = 300;
const PRESENTATION_OBJECT_MAX_CHARS = 32;

/** How many rows of a list payload are copied into `items`. */
const PRESENTATION_MAX_ITEMS = 5;

/** Workspace-directory sections whose result counts add up to `count`. */
const PRESENTATION_DIRECTORY_SECTIONS = ['favorites', 'team', 'shared', 'private'];

/**
 * One row of a list result copied into presentation meta.
 * @typedef {Object} PresentationItem
 * @property {string} [object]
 * @property {string} [id]
 * @property {string} [title]
 * @property {string} [url]
 */

/**
 * The bounded, replayable facts a FlowUs result card is built from. `v`
 * versions the shape; `tool` is the exact raw MCP tool name; `kind` selects
 * the card family. Optional fields are omitted when absent.
 * @typedef {Object} PresentationMeta
 * @property {1} v
 * @property {string} tool
 * @property {'page' | 'database' | 'block' | 'mind_map' | 'workspace' | 'workspace_directory' | 'list' | 'search' | 'error' | 'other'} kind
 * @property {string} [title]
 * @property {string} [id]
 * @property {string} [url]
 * @property {number} [count]
 * @property {boolean} [hasMore]
 * @property {PresentationItem[]} [items]
 */

/**
 * Whether a value is a plain object record (not null, not an array).
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Copy one primitive fact, trimmed and capped so no caller-owned object can
 * leak into the persisted meta.
 * @param {unknown} raw
 * @param {number} maxChars
 * @returns {string | undefined}
 */
function boundedString(raw, maxChars) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (trimmed.length === 0) return undefined;
  return trimmed.length > maxChars ? trimmed.slice(0, maxChars) : trimmed;
}

/**
 * Keep only http(s) links, capped. A `javascript:`, `data:`, or file URL is
 * never copied, so a card cannot become an injection vector.
 * @param {unknown} raw
 * @returns {string | undefined}
 */
function boundedUrl(raw) {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!/^https?:\/\//u.test(trimmed)) return undefined;
  return trimmed.length > PRESENTATION_URL_MAX_CHARS ? trimmed.slice(0, PRESENTATION_URL_MAX_CHARS) : trimmed;
}

/**
 * Plain text of one rich-text fragment, for both the `plain_text` and the
 * `text.content` shapes FlowUs uses.
 * @param {unknown} fragment
 * @returns {string | undefined}
 */
function richTextFragment(fragment) {
  if (typeof fragment === 'string') return fragment;
  if (!isRecord(fragment)) return undefined;
  if (typeof fragment.plain_text === 'string') return fragment.plain_text;
  const text = fragment.text;
  if (typeof text === 'string') return text;
  if (isRecord(text) && typeof text.content === 'string') return text.content;
  return undefined;
}

/**
 * Plain text of a rich-text array (or single fragment).
 * @param {unknown} raw
 * @returns {string | undefined}
 */
function richText(raw) {
  if (Array.isArray(raw)) {
    for (const fragment of raw) {
      const text = richTextFragment(fragment);
      if (typeof text === 'string' && text.trim().length > 0) return text;
    }
    return undefined;
  }
  return richTextFragment(raw);
}

/**
 * Extract a title from a page-like record: `properties.title.title[...]`
 * first, then a top-level `title` or `name`. Never body text, never args.
 * @param {Record<string, unknown>} record
 * @returns {string | undefined}
 */
function extractTitle(record) {
  if (isRecord(record.properties)) {
    const propertyTitle = record.properties.title;
    if (propertyTitle !== undefined) {
      const richTitle = isRecord(propertyTitle) && 'title' in propertyTitle ? propertyTitle.title : propertyTitle;
      const title = boundedString(richText(richTitle), PRESENTATION_TITLE_MAX_CHARS);
      if (title !== undefined) return title;
    }
  }
  for (const key of ['title', 'name']) {
    const title = boundedString(richText(record[key]), PRESENTATION_TITLE_MAX_CHARS);
    if (title !== undefined) return title;
  }
  return undefined;
}

/**
 * Map one list entry to the compact item shape; non-object entries contribute
 * an empty item but still count toward `count`.
 * @param {unknown} entry
 * @returns {PresentationItem}
 */
function extractItem(entry) {
  /** @type {PresentationItem} */
  const item = {};
  if (!isRecord(entry)) return item;
  const object = boundedString(entry.object, PRESENTATION_OBJECT_MAX_CHARS);
  if (object !== undefined) item.object = object;
  const id = boundedString(entry.id, PRESENTATION_ID_MAX_CHARS);
  if (id !== undefined) item.id = id;
  const title = extractTitle(entry);
  if (title !== undefined) item.title = title;
  const url = boundedUrl(entry.url);
  if (url !== undefined) item.url = url;
  return item;
}

/**
 * Parse a tool text projection as JSON only when it is a complete JSON object or
 * array within the parse budget. Prose, fenced blocks, and oversized schemas are
 * left unparsed so a result never pays for a giant parse it cannot use.
 * @param {unknown} text
 * @returns {unknown}
 */
function parseJsonText(text) {
  if (typeof text !== 'string' || text.length > PRESENTATION_TEXT_JSON_MAX_CHARS) return undefined;
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > PRESENTATION_TEXT_JSON_MAX_CHARS) return undefined;
  const first = trimmed[0];
  if (first !== '{' && first !== '[') return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

/**
 * Prefer `structuredContent`; when it is absent or unusable, fall back to a
 * text projection that is itself a JSON object or array.
 * @param {unknown} value
 * @returns {unknown}
 */
function readPayload(value) {
  if (!isRecord(value)) return undefined;
  const structured = value.structuredContent;
  if (structured !== undefined && structured !== null) {
    if (typeof structured === 'object') return structured;
    if (typeof structured === 'string') {
      const parsed = parseJsonText(structured);
      if (parsed !== undefined) return parsed;
    }
  }
  return parseJsonText(value.text);
}

/**
 * Read the result array a list payload carries: an array root, or the `results`
 * of a `{ object: 'list', results: [...] }` envelope.
 * @param {unknown} payload
 * @returns {unknown[] | undefined}
 */
function listResults(payload) {
  if (Array.isArray(payload)) return payload;
  if (!isRecord(payload)) return undefined;
  if (Array.isArray(payload.results)) return payload.results;
  if (payload.object === 'list') return [];
  return undefined;
}

/**
 * Map a recognized `object` discriminator to a card kind.
 * @param {unknown} payload
 * @returns {PresentationMeta['kind']}
 */
function objectKind(payload) {
  if (!isRecord(payload) || typeof payload.object !== 'string') return 'other';
  switch (payload.object) {
    case 'page':
      return 'page';
    case 'database':
      return 'database';
    case 'block':
      return 'block';
    case 'mind_map':
      return 'mind_map';
    case 'workspace':
      return 'workspace';
    case 'workspace_directory':
      return 'workspace_directory';
    case 'error':
      return 'error';
    default:
      return 'other';
  }
}

/**
 * Total entries across a workspace directory's four result sections.
 * @param {Record<string, unknown>} payload
 * @returns {number}
 */
function countDirectoryEntries(payload) {
  let total = 0;
  for (const section of PRESENTATION_DIRECTORY_SECTIONS) {
    const entries = payload[section];
    if (Array.isArray(entries)) {
      total += entries.length;
    } else if (isRecord(entries) && Array.isArray(entries.results)) {
      total += entries.results.length;
    }
  }
  return total;
}

/**
 * Serialized size of one meta, measured the same way a persisted session event
 * measures it.
 * @param {PresentationMeta} meta
 * @returns {number}
 */
function serializedMetaLength(meta) {
  return JSON.stringify(meta).length;
}

/**
 * Enforce the persisted-size ceiling: drop list rows from the end first, then
 * the optional title and url (and, only if a pathological tool name still makes
 * the base overflow, the optional id). `count`, `hasMore` and `tool` survive.
 * @param {PresentationMeta} meta
 * @returns {PresentationMeta}
 */
function boundPresentationMeta(meta) {
  if (serializedMetaLength(meta) <= PRESENTATION_META_MAX_CHARS) return meta;
  if (Array.isArray(meta.items)) {
    while (meta.items.length > 0 && serializedMetaLength(meta) > PRESENTATION_META_MAX_CHARS) meta.items.pop();
    if (meta.items.length === 0) delete meta.items;
  }
  if (serializedMetaLength(meta) > PRESENTATION_META_MAX_CHARS) {
    delete meta.title;
    if (serializedMetaLength(meta) > PRESENTATION_META_MAX_CHARS) delete meta.url;
  }
  if (serializedMetaLength(meta) > PRESENTATION_META_MAX_CHARS) delete meta.id;
  return meta;
}

/**
 * Project one canonical FlowUs tool value into the bounded presentation meta
 * the harness persists as `tool/result.meta`.
 *
 * Pure and replay-stable: the result depends only on `rawName` and the value's
 * own `structuredContent` / text JSON, never on the arguments, the clock, or
 * any host state. Only primitives are copied (title, id, url, object, count,
 * hasMore and up to five list rows), so body text and secrets never reach the
 * card, and the serialized object stays within 1 500 characters.
 *
 * @param {string} rawName - raw MCP tool name, kept verbatim as `tool`.
 * @param {unknown} value - canonical value `{ text, blocks, structuredContent?, isError }`.
 * @returns {PresentationMeta}
 */
export function buildPresentationMeta(rawName, value) {
  /** @type {string} */
  let tool;
  try {
    tool = typeof rawName === 'string' ? rawName : String(rawName);
  } catch {
    tool = '';
  }
  try {
    /** @type {PresentationMeta} */
    const meta = { v: PRESENTATION_META_VERSION, tool, kind: 'other' };
    const payload = readPayload(value);
    if (payload === undefined || payload === null) return meta;

    const results = listResults(payload);
    if (results !== undefined) {
      meta.kind = rawName.startsWith('flowus_search') ? 'search' : 'list';
      meta.count = results.length;
      if (isRecord(payload) && payload.has_more === true) meta.hasMore = true;
      if (results.length > 0) meta.items = results.slice(0, PRESENTATION_MAX_ITEMS).map((entry) => extractItem(entry));
      return boundPresentationMeta(meta);
    }

    const kind = objectKind(payload);
    meta.kind = kind;
    if (kind === 'other' || !isRecord(payload)) return meta;
    if (kind === 'workspace_directory') {
      meta.count = countDirectoryEntries(payload);
      return boundPresentationMeta(meta);
    }
    const title = extractTitle(payload);
    if (title !== undefined) meta.title = title;
    const id = boundedString(payload.id, PRESENTATION_ID_MAX_CHARS);
    if (id !== undefined) meta.id = id;
    const url = boundedUrl(payload.url);
    if (url !== undefined) meta.url = url;
    return boundPresentationMeta(meta);
  } catch {
    // A throwing getter or proxy must not fail a successful FlowUs call; the
    // card falls back to the generic kind without any copied facts.
    return { v: PRESENTATION_META_VERSION, tool, kind: 'other' };
  }
}

/**
 * The presentation kind for one FlowUs tool, from its own name.
 *
 * The harness renders a call card from this: searches and reads should not look
 * like the calls that change the workspace.
 * @param {string} rawName
 * @param {boolean} readOnly
 * @returns {'read' | 'search' | 'fetch' | 'edit' | 'other'}
 */
export function toolCallKind(rawName, readOnly) {
  const rest = String(rawName).replace(/^flowus_/u, '');
  if (/^search/u.test(rest)) return 'search';
  if (/^fetch/u.test(rest)) return 'fetch';
  if (/^(get|list|help)/u.test(rest)) return 'read';
  if (/^(create|append|update|edit|move|mutate|upload|duplicate)/u.test(rest)) return 'edit';
  return readOnly ? 'read' : 'edit';
}

/**
 * A human label for one tool: the server's own prefix is noise in a card title.
 * @param {string} rawName
 * @returns {string}
 */
export function humanToolLabel(rawName) {
  return String(rawName).replace(/^flowus_/u, '').replace(/_/gu, ' ');
}

/** Argument keys worth showing next to the card title, most specific first. */
const TITLE_ARG_KEYS = ['query', 'parent_id', 'page_id', 'database_id', 'record_id', 'url', 'name', 'title', 'id', 'node_id'];

/**
 * Build the pending-call card title: what this call is about, at a glance.
 * @param {string} rawName
 * @param {unknown} args
 * @returns {string}
 */
export function presentCallTitle(rawName, args) {
  const record = args && typeof args === 'object' ? /** @type {Record<string, unknown>} */ (args) : {};
  const label = `FlowUs · ${humanToolLabel(rawName)}`;
  for (const key of TITLE_ARG_KEYS) {
    const value = record[key];
    const text = Array.isArray(value) ? value.filter((entry) => typeof entry === 'string').join(', ') : typeof value === 'string' || typeof value === 'number' ? String(value) : '';
    if (text.trim().length > 0) return `${label}: ${text.trim().slice(0, 60)}`;
  }
  return label;
}

/**
 * Build the model-facing description for one MCP tool.
 * @param {{ name: string, title?: string, description?: string }} tool
 * @returns {string}
 */
export function describeTool(tool) {
  const parts = [];
  const summary = typeof tool.description === 'string' && tool.description.trim().length > 0
    ? tool.description.trim()
    : typeof tool.title === 'string' && tool.title.trim().length > 0
      ? tool.title.trim()
      : `FlowUs MCP tool "${tool.name}"`;
  parts.push(summary);
  if (!summary.includes(tool.name)) parts.push(`(FlowUs MCP tool: ${tool.name})`);
  return parts.join('\n');
}

/**
 * Build registry-ready definitions for one discovered tool generation.
 *
 * Every definition calls back into {@link callTool} with the raw MCP name; the
 * public name is only ever model-facing. A duplicate public name or a tool
 * that requires the unsupported task-based execution extension rejects the
 * whole generation before anything is registered.
 *
 * @param {object} options
 * @param {object[]} options.tools - raw MCP tool definitions.
 * @param {string} options.serverName - namespace segment for public names.
 * @param {(rawName: string, args: Record<string, unknown>, options: { signal?: AbortSignal, idempotent?: boolean }) => Promise<{ text: string, blocks: unknown[], structuredContent?: unknown, isError: boolean }>} options.callTool
 *   `idempotent` says whether a transient failure may be replayed: the bridge
 *   passes the server's own read-only hint, so a write is never retried here.
 * @param {number} options.toolCallTimeoutMs
 * @param {number} [options.maxResultChars] - ceiling for one rendered result.
 * @param {boolean} [options.deferLoading] - publish the tools as deferred, so the harness keeps them out of the always-on schema block.
 * @param {(message: string) => void} [options.log]
 * @returns {Array<{ publicName: string, rawName: string, definition: object, description: string, readOnly: boolean }>}
 */
export function buildFlowusToolDefinitions(options) {
  const { tools, serverName, callTool, toolCallTimeoutMs } = options;
  const maxResultChars = options.maxResultChars ?? DEFAULT_MAX_TEXT_CHARS;
  const deferred = options.deferLoading === true;
  const log = options.log ?? (() => {});
  /** @type {Map<string, object>} */
  const definitions = new Map();
  /** @type {Array<{ publicName: string, rawName: string, definition: object, description: string, readOnly: boolean }>} */
  const built = [];

  for (const tool of Array.isArray(tools) ? tools : []) {
    if (!tool || typeof tool.name !== 'string' || tool.name.length === 0) continue;
    if (tool.execution?.taskSupport === 'required') {
      log(`flowus: skipping tool ${tool.name}: it requires the MCP task execution extension, which this plugin does not implement`);
      continue;
    }
    const publicName = publicToolName(serverName, tool.name);
    if (definitions.has(publicName)) {
      throw new Error(`flowus: the server listed tool "${tool.name}" twice (public name ${publicName}); refusing to register an ambiguous tool set`);
    }
    // One read of the server's own hint, used both for local scheduling and for
    // the read-only/write label the settings page shows.
    const readOnly = tool.annotations?.readOnlyHint === true;
    // Compiled through an untyped options object so the same source typechecks
    // against 0.2.x releases (which do not declare `host`) and 0.3.0 (where
    // `host: 'independent'` keeps a FlowUs call working from SSH/remote
    // execution hosts: the call targets FlowUs, not the machine running it).
    const definition = defineTool(/** @type {any} */ ({
      name: publicName,
      description: describeTool(tool),
      host: 'independent',
      parameters: /** @type {import('@deepseek-ai/dsh-tools').ParameterSchemaSpec} */ (buildParameterSpec(tool.inputSchema)),
      output: {
        // The DSL's inferred value shape collapses in plain JavaScript, where an
        // object literal widens `type` to `string`; the shared constant is
        // checked against the harness instead by
        // tests/tool-bridge.test.js (`valueSchemaSpecToJsonSchema` +
        // `assertSupportedJsonSchema`).
        schema: /** @type {import('@deepseek-ai/dsh-tools').ValueSchemaSpec} */ (CALL_RESULT_OUTPUT_SCHEMA),
        render: (_args, value) => renderCallResult(value, maxResultChars),
        // Persisted as `tool/result.meta` and replayed for the Web toolviews.
        // Pure, bounded and value-only: it never reads args or body text.
        presentationMeta: (_args, value) => buildPresentationMeta(tool.name, value),
      },
      timeoutMs: toolCallTimeoutMs,
      isConcurrencySafe: () => readOnly,
      // One card the transcript can read: the kind separates reads and searches
      // from the calls that change the workspace, and the title says what the
      // call is about instead of dumping its arguments.
      presentCall: (args) => ({ card: 'generic', kind: toolCallKind(tool.name, readOnly), title: presentCallTitle(tool.name, args) }),
      // Opt-in: with deferred loading the harness keeps these schemas out of the
      // always-on tool block and activates them through a tool-addition message.
      ...(deferred ? { deferLoading: true } : {}),
      execute: async (args, exec) => {
        let value;
        try {
          // The read-only hint doubles as the replay permission: a gateway 5xx is
          // retried for every tool, an ambiguous failure only for a read.
          value = await callTool(tool.name, args, { signal: exec.signal, idempotent: readOnly });
        } catch (error) {
          // Transport text can be a whole gateway HTML page; the model gets the
          // short, markup-free description instead (the session logs the raw one).
          throw new Error(describeFailure(error));
        }
        if (value.isError) throw new Error(value.text.length > 0 ? value.text : `FlowUs tool ${tool.name} reported an error`);
        // Same collapsed inference as above: the runtime shape is the value the
        // session normalized, and its output schema is enforced by the registry.
        return /** @type {never} */ (/** @type {unknown} */ (value));
      },
    }));
    definitions.set(publicName, definition);
    built.push({ publicName, rawName: tool.name, definition, description: describeTool(tool), readOnly });
  }
  return built;
}
