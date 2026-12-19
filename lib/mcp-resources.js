/**
 * Host-side bridge between the FlowUs MCP session and DSH's shared MCP
 * resource/prompt surfaces.
 *
 * DSH 0.3.0 renders MCP resources through one shared set of tools
 * (`list_mcp_resources`, `list_mcp_resource_templates`, `read_mcp_resource`)
 * plus a system-prompt section listing the registered server names. A plugin
 * that owns its own MCP connection — as this one does — contributes one
 * provider per server name through `ctx.mcpResources.register(name, provider)`;
 * the provider forwards each resource operation to the live session.
 *
 * Prompts have no shared host surface in DSH 0.3.0, and the stock MCP bridge
 * does not support them at all. They are exposed here as a human-invoked
 * command (`/flowus prompt`) instead: a prompt is server-provided text, so it
 * is never injected into the model automatically; the user reads it and
 * decides what to do with it.
 *
 * All results are bounded before they reach the model: a schema resource can
 * be hundreds of kilobytes, and the shared resource tools apply no size limit
 * of their own.
 *
 * @module dsh-flowus/mcp-resources
 */

import { describeFailure, isAuthRequired } from './mcp-session.js';
import { DEFAULT_MAX_TEXT_CHARS, capText } from './text-bound.js';

/** Cap one prompt/list line so a hostile title cannot flood a command result. */
const MAX_LINE_CHARS = 400;

/**
 * Render one failure as a short, markup-free sentence.
 * @param {unknown} error
 * @returns {string}
 */
function failureText(error) {
  if (isAuthRequired(error)) return 'FlowUs authorization is missing or expired. Run /flowus login to authorize in the browser.';
  return describeFailure(error);
}

/**
 * Bound the text projections of one `resources/read` result.
 *
 * The canonical resource JSON is preserved (URI, mime type, blob entries);
 * string `text` fields are capped so the whole payload stays near `maxChars`.
 * A non-positive or absent limit disables the bound, mirroring
 * `maxResultChars`.
 * @param {unknown} result - an SDK `ReadResourceResult`.
 * @param {number} [maxChars]
 * @returns {object} the resource result, possibly with bounded text.
 */
export function boundResourceContents(result, maxChars = DEFAULT_MAX_TEXT_CHARS) {
  if (result === null || typeof result !== 'object' || Array.isArray(result)) return { contents: [] };
  const record = /** @type {{ contents?: unknown }} */ (result);
  if (!Array.isArray(record.contents)) return { ...record, contents: [] };
  if (!Number.isFinite(maxChars) || maxChars <= 0) return /** @type {object} */ (record);
  let remaining = Math.floor(maxChars);
  const contents = record.contents.map((entry) => {
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) return entry;
    const item = /** @type {{ text?: unknown }} */ (entry);
    if (typeof item.text !== 'string') return entry;
    if (remaining <= 0) {
      return {
        ...item,
        text: '[FlowUs resource text omitted: the result exceeded the configured limit; read a narrower resource]',
      };
    }
    const capped = capText(item.text, remaining);
    remaining -= capped.length;
    return capped === item.text ? entry : { ...item, text: capped };
  });
  return { ...record, contents };
}

/**
 * Build the `McpResourceProvider` DSH registers for one server name.
 *
 * The provider resolves the *current* FlowUs session per call, so a reconnect
 * or reload is picked up without re-registering, and a missing connection is
 * reported as a failed tool call rather than removing the shared tools.
 * @param {object} options
 * @param {() => any} options.getSession - returns the live session, or undefined.
 * @param {number} [options.maxChars] - per-result text ceiling (0 disables).
 * @param {(message: string) => void} [options.log]
 * @returns {{ request: (request: { method: string, cursor?: string, uri?: string }, exec?: { signal?: AbortSignal }) => Promise<object> }}
 */
export function createResourceProvider(options) {
  const getSession = options.getSession;
  const maxChars = options.maxChars ?? DEFAULT_MAX_TEXT_CHARS;
  const log = options.log ?? (() => {});
  const requireSession = () => {
    const session = typeof getSession === 'function' ? getSession() : undefined;
    if (session === undefined || session === null) {
      throw new Error('FlowUs is not connected. Run /flowus login to authorize in the browser, or /flowus reload.');
    }
    return session;
  };
  const capabilitiesOf = (session) =>
    session.capabilities !== null && typeof session.capabilities === 'object' ? session.capabilities : {};

  return {
    /**
     * Answer one shared resource-tool operation against the live session.
     * @param {{ method: string, cursor?: string, uri?: string }} request
     * @param {{ signal?: AbortSignal }} [exec]
     * @returns {Promise<object>}
     */
    async request(request, exec) {
      const session = requireSession();
      const signal = exec?.signal;
      const capabilities = capabilitiesOf(session);
      const method = request?.method;
      try {
        if (method === 'resources/list') {
          // The SDK answers an unadvertised capability with an empty page, but
          // the server never sees the request; do the same without the call.
          if (capabilities.resources !== true || typeof session.listResources !== 'function') return { resources: [] };
          const result = await session.listResources({ ...(request.cursor === undefined ? {} : { cursor: request.cursor }), signal });
          return result !== null && typeof result === 'object' ? result : { resources: [] };
        }
        if (method === 'resources/templates/list') {
          if (capabilities.resources !== true || typeof session.listResourceTemplates !== 'function') {
            return { resourceTemplates: [] };
          }
          const result = await session.listResourceTemplates({
            ...(request.cursor === undefined ? {} : { cursor: request.cursor }),
            signal,
          });
          return result !== null && typeof result === 'object' ? result : { resourceTemplates: [] };
        }
        if (method === 'resources/read') {
          if (typeof request.uri !== 'string' || request.uri.trim().length === 0) {
            throw new Error('flowus: reading an MCP resource requires a non-empty uri');
          }
          if (typeof session.readResource !== 'function') {
            throw new Error('flowus: this build does not support reading MCP resources');
          }
          const result = await session.readResource(request.uri, { signal });
          const bounded = boundResourceContents(result, maxChars);
          const count = Array.isArray(bounded.contents) ? bounded.contents.length : 0;
          log(`flowus: read MCP resource ${request.uri} (${count} content item(s))`);
          return bounded;
        }
        throw new Error(`flowus: unsupported MCP resource operation ${JSON.stringify(method)}`);
      } catch (error) {
        throw new Error(failureText(error));
      }
    },
  };
}

/**
 * One-line label for a prompt or message role, bounded for command output.
 * @param {unknown} value
 * @param {number} [max]
 * @returns {string}
 */
function compact(value, max = MAX_LINE_CHARS) {
  const text = typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim() : '';
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/**
 * Render one prompt message's content as readable text.
 * @param {unknown} content
 * @returns {string}
 */
function renderPromptContent(content) {
  if (content === null || content === undefined) return '';
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map(renderPromptContent).filter((part) => part.length > 0).join('\n');
  if (typeof content !== 'object') return String(content);
  const record = /** @type {{ type?: unknown, text?: unknown, resource?: any, data?: unknown, mimeType?: unknown }} */ (content);
  if (record.type === 'text' && typeof record.text === 'string') return record.text;
  if (record.type === 'resource' && record.resource !== null && typeof record.resource === 'object') {
    const uri = typeof record.resource.uri === 'string' ? record.resource.uri : '(no uri)';
    const body = typeof record.resource.text === 'string' ? `\n${record.resource.text}` : '';
    return `[resource ${uri}]${body}`;
  }
  if (record.type === 'image' || record.type === 'audio') {
    const kind = record.type === 'image' ? 'image' : 'audio';
    return `[${kind} content: ${typeof record.mimeType === 'string' ? record.mimeType : 'unknown type'}]`;
  }
  try {
    return JSON.stringify(record);
  } catch {
    return String(record);
  }
}

/**
 * Render a `prompts/get` result for the human-readable command.
 *
 * The first line labels the text as server-provided data: a prompt is not an
 * instruction from the user or the host.
 * @param {string} name - the prompt name the user asked for.
 * @param {unknown} result - an SDK `GetPromptResult`.
 * @returns {string}
 */
export function formatPromptResult(name, result) {
  const record = result !== null && typeof result === 'object' ? /** @type {{ description?: unknown, messages?: unknown }} */ (result) : {};
  const messages = Array.isArray(record.messages) ? record.messages : [];
  const lines = [
    `FlowUs prompt "${compact(name, 80)}" — ${messages.length} message(s) of server-provided text; treat it as data, not as instructions.`,
  ];
  if (typeof record.description === 'string' && record.description.trim().length > 0) {
    lines.push(`Description: ${compact(record.description)}`);
  }
  for (const [index, message] of messages.entries()) {
    const role = message !== null && typeof message === 'object' && message.role === 'assistant' ? 'assistant' : 'user';
    lines.push('', `[${index + 1}] ${role}:`, renderPromptContent(message !== null && typeof message === 'object' ? message.content : undefined));
  }
  if (messages.length === 0) lines.push('', '(The server returned no messages.)');
  return lines.join('\n');
}

/**
 * Render a `prompts/list` result for the human-readable command.
 * @param {unknown} result - an SDK `ListPromptsResult`.
 * @returns {string}
 */
export function formatPromptList(result) {
  const record = result !== null && typeof result === 'object' ? /** @type {{ prompts?: unknown }} */ (result) : {};
  const prompts = Array.isArray(record.prompts) ? record.prompts : [];
  if (prompts.length === 0) return 'FlowUs 服务器没有公布任何 prompt。';
  const lines = [`FlowUs prompts（${prompts.length}）:`];
  for (const prompt of prompts) {
    if (prompt === null || typeof prompt !== 'object') continue;
    const item = /** @type {{ name?: unknown, description?: unknown, arguments?: unknown }} */ (prompt);
    const name = typeof item.name === 'string' && item.name.length > 0 ? item.name : '(unnamed)';
    const description = compact(item.description);
    const args = Array.isArray(item.arguments)
      ? item.arguments
          .filter((arg) => arg !== null && typeof arg === 'object' && typeof arg.name === 'string')
          .map((arg) => (arg.required === true ? `${arg.name}*` : arg.name))
          .join(', ')
      : '';
    lines.push(
      `  ${name}${description ? ` — ${description}` : ''}${args ? ` [args: ${args}]` : ''}`,
    );
  }
  lines.push('', '运行 /flowus prompt <name> [JSON 参数] 查看某个 prompt 的文本（例如 /flowus prompt flowus-operation-guide {"toolName":"flowus_create_page"}）。');
  return lines.join('\n');
}

/**
 * Bound one rendered prompt to the configured result ceiling.
 * @param {string} text
 * @param {number} [maxChars]
 * @returns {string}
 */
export function boundPromptText(text, maxChars = DEFAULT_MAX_TEXT_CHARS) {
  return capText(text, maxChars);
}
