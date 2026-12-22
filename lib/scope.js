/**
 * Per-conversation FlowUs page scope.
 *
 * The composer picker stores a small allowlist of FlowUs pages per DSH
 * session. The host enforces it at the tool boundary: direct calls must target
 * a selected page (or a block/database/mind-map id the user selected), and
 * list/search results are filtered before they reach the model. With no
 * selection the conversation keeps the original unrestricted behaviour.
 *
 * @module dsh-flowus/scope
 */

/** Tools whose result is a page collection and must be filtered by the allowlist. */
export const SCOPE_FILTER_TOOLS = Object.freeze(new Set([
  'flowus_search_text',
  'flowus_search_semantic',
  'flowus_list_pages',
  'flowus_list_workspace_directory',
  'flowus_list_team_pages',
  'flowus_list_private_pages',
  'flowus_list_share_pages',
  'flowus_list_favorite_pages',
]));

/** Read-only tools that expose workspace/user metadata rather than page content. */
export const SCOPE_GLOBAL_READ_TOOLS = Object.freeze(new Set([
  'flowus_help',
  'flowus_get_space',
  'flowus_get_current_user',
  'flowus_get_user',
  'flowus_list_users',
]));

/** Argument keys that identify the page-like object a tool call targets. */
export const SCOPE_TARGET_KEYS = Object.freeze(new Set([
  'page_id',
  'parent_page_id',
  'parent_id',
  'block_id',
  'database_id',
  'mind_map_id',
]));

/** Maximum pages one conversation may select. */
export const MAX_SCOPE_PAGES = 200;

/**
 * @param {unknown} value
 * @returns {value is Record<string, any>}
 */
function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Sanitize one page chosen in the composer picker.
 * @param {unknown} raw
 * @returns {{ id: string, title: string, type?: string, url?: string } | undefined}
 */
export function sanitizeScopePage(raw) {
  if (!isRecord(raw)) return undefined;
  const id = typeof raw.id === 'string' ? raw.id.trim() : '';
  if (id.length === 0 || id.length > 80) return undefined;
  const title = typeof raw.title === 'string' ? raw.title.trim().slice(0, 120) : '';
  const page = { id, title: title || id };
  if (typeof raw.type === 'string' && raw.type.trim().length > 0) page.type = raw.type.trim().slice(0, 32);
  if (typeof raw.url === 'string' && /^https?:\/\//u.test(raw.url.trim())) page.url = raw.url.trim().slice(0, 300);
  return page;
}

/**
 * Sanitize and deduplicate a selection, preserving picker order.
 * @param {unknown} pages
 * @returns {Array<{ id: string, title: string, type?: string, url?: string }>}
 */
export function sanitizeScopePages(pages) {
  if (!Array.isArray(pages)) return [];
  const seen = new Set();
  const out = [];
  for (const raw of pages) {
    const page = sanitizeScopePage(raw);
    if (!page || seen.has(page.id)) continue;
    seen.add(page.id);
    out.push(page);
    if (out.length >= MAX_SCOPE_PAGES) break;
  }
  return out;
}

/**
 * Normalize the persisted scopes document.
 * @param {unknown} raw
 * @returns {{ version: 1, sessions: Record<string, { pages: Array<{ id: string, title: string, type?: string, url?: string }>, updatedAt: string }> }}
 */
export function normalizeScopeDocument(raw) {
  /** @type {{ version: 1, sessions: Record<string, { pages: Array<{ id: string, title: string, type?: string, url?: string }>, updatedAt: string }> }} */
  const doc = { version: 1, sessions: {} };
  if (!isRecord(raw) || !isRecord(raw.sessions)) return doc;
  for (const [sessionId, entry] of Object.entries(raw.sessions)) {
    if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 200) continue;
    if (!isRecord(entry)) continue;
    const pages = sanitizeScopePages(entry.pages);
    if (pages.length === 0) continue;
    doc.sessions[sessionId] = { pages, updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '' };
  }
  return doc;
}

/**
 * Read the selected pages for one session.
 * @param {{ sessions: Record<string, { pages: Array<{ id: string, title: string, type?: string, url?: string }> }> }} doc
 * @param {string} sessionId
 * @returns {Array<{ id: string, title: string, type?: string, url?: string }>}
 */
export function getScopePages(doc, sessionId) {
  if (!isRecord(doc) || !isRecord(doc.sessions) || typeof sessionId !== 'string') return [];
  const entry = doc.sessions[sessionId];
  return isRecord(entry) && Array.isArray(entry.pages) ? entry.pages : [];
}

/**
 * Return a new document with one session's selection replaced. An empty
 * selection removes the entry, restoring unrestricted access.
 * @param {ReturnType<typeof normalizeScopeDocument>} doc
 * @param {string} sessionId
 * @param {unknown} pages
 * @param {string} [now]
 */
export function setScopePages(doc, sessionId, pages, now = new Date().toISOString()) {
  const next = normalizeScopeDocument(doc);
  if (typeof sessionId !== 'string' || sessionId.length === 0 || sessionId.length > 200) return next;
  const clean = sanitizeScopePages(pages);
  if (clean.length === 0) delete next.sessions[sessionId];
  else next.sessions[sessionId] = { pages: clean, updatedAt: now };
  return next;
}

/**
 * Collect every page-like target id in a tool's arguments, including nested
 * bodies such as `body.parent_id` or `parent.page_id`.
 * @param {unknown} value
 * @returns {Set<string>}
 */
export function extractScopeTargetIds(value) {
  const ids = new Set();
  const seen = new WeakSet();
  const visit = (node, depth) => {
    if (depth > 12 || node === null || typeof node !== 'object') return;
    if (seen.has(node)) return;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const entry of node) visit(entry, depth + 1);
      return;
    }
    for (const [key, entry] of Object.entries(node)) {
      if (SCOPE_TARGET_KEYS.has(key) && typeof entry === 'string' && entry.trim().length > 0) ids.add(entry.trim());
      visit(entry, depth + 1);
    }
  };
  visit(value, 0);
  return ids;
}

/**
 * Decide whether one FlowUs tool call is inside the session's page scope.
 * @param {string} rawName
 * @param {unknown} args
 * @param {Set<string> | string[]} allowedIds
 * @returns {{ kind: 'allow' } | { kind: 'deny', reason: string }}
 */
export function decideScopeCall(rawName, args, allowedIds) {
  const allowed = allowedIds instanceof Set ? allowedIds : new Set(allowedIds);
  if (allowed.size === 0) return { kind: 'allow' };
  const targets = extractScopeTargetIds(args);
  if (targets.size > 0) {
    const outside = [...targets].filter((id) => !allowed.has(id));
    if (outside.length === 0) return { kind: 'allow' };
    return {
      kind: 'deny',
      reason: `FlowUs 页面范围已启用：本次对话只能访问所选页面，${rawName} 的目标不在范围内。请让用户在输入框的 FlowUs 页面控件中调整选择，不要尝试绕过。`,
    };
  }
  if (SCOPE_GLOBAL_READ_TOOLS.has(rawName) || SCOPE_FILTER_TOOLS.has(rawName)) return { kind: 'allow' };
  return {
    kind: 'deny',
    reason: `FlowUs 页面范围已启用：无法确认 ${rawName} 的目标是否在所选页面内，已拒绝。请让用户调整 FlowUs 页面范围或清除范围。`,
  };
}

/**
 * Filter one page-collection payload down to the allowed page ids.
 * @param {string} rawName
 * @param {unknown} payload
 * @param {Set<string> | string[]} allowedIds
 * @returns {{ ok: true, payload: unknown } | { ok: false }}
 */
export function filterFlowUsPayload(rawName, payload, allowedIds) {
  const allowed = allowedIds instanceof Set ? allowedIds : new Set(allowedIds);
  if (!SCOPE_FILTER_TOOLS.has(rawName)) return { ok: true, payload };
  const keep = (entry) => isRecord(entry) && typeof entry.id === 'string' && allowed.has(entry.id);
  if (Array.isArray(payload)) return { ok: true, payload: payload.filter(keep) };
  if (!isRecord(payload)) return { ok: false };
  if (payload.object === 'workspace_directory') {
    const next = { ...payload };
    for (const section of ['favorites', 'team', 'shared', 'private']) {
      const value = payload[section];
      if (Array.isArray(value)) next[section] = value.filter(keep);
      else if (isRecord(value) && Array.isArray(value.results)) next[section] = { ...value, results: value.results.filter(keep) };
    }
    return { ok: true, payload: next };
  }
  if (Array.isArray(payload.results)) return { ok: true, payload: { ...payload, results: payload.results.filter(keep) } };
  return { ok: false };
}

/**
 * Filter one canonical FlowUs tool value and rebuild its text/structured
 * projections so neither the model nor the presentation metadata sees pages
 * outside the allowlist.
 * @param {string} rawName
 * @param {unknown} value
 * @param {Set<string> | string[]} allowedIds
 * @returns {{ ok: true, value: Record<string, unknown> } | { ok: false }}
 */
export function filterFlowUsValue(rawName, value, allowedIds) {
  if (!isRecord(value)) return { ok: false };
  let payload = value.structuredContent;
  if (typeof payload === 'string') {
    try { payload = JSON.parse(payload); } catch { return { ok: false }; }
  }
  if (payload === undefined) {
    if (typeof value.text !== 'string') return { ok: false };
    try { payload = JSON.parse(value.text); } catch { return { ok: false }; }
  }
  const filtered = filterFlowUsPayload(rawName, payload, allowedIds);
  if (!filtered.ok) return { ok: false };
  const text = JSON.stringify(filtered.payload);
  return { ok: true, value: { ...value, text, blocks: [{ type: 'text', text }], structuredContent: filtered.payload } };
}