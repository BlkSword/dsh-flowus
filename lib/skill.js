/**
 * Ship the plugin's own FlowUs skill with the plugin.
 *
 * `SKILL.md` at the package root is the operating manual for the `flowus_*`
 * tools: look the arguments up before calling, one call at a time, bind every
 * ID to something that was actually read. It used to be repository
 * documentation that the installed package did not contain, so an agent could
 * only follow those rules if a human happened to copy the file into
 * `<DSH_HOME>/skills`.
 *
 * When the host exposes a skill registry (`ctx.skills`), the plugin registers
 * the same document as a runtime skill, so installing the plugin is enough for
 * the model to see it. The registry ranks a project skill above a runtime one,
 * so a workspace can still override it by writing its own `flowus` skill.
 *
 * @module dsh-flowus/skill
 */

import { readFileSync } from 'node:fs';

/** The skill id the model addresses and the registry deduplicates on. */
export const SKILL_ID = 'flowus';

/** Origin bucket reported for the shipped copy: it travels with the package. */
export const SKILL_SOURCE = 'bundled';

/** Locator for the shipped document. */
const SKILL_URL = new URL('../SKILL.md', import.meta.url);

/** The registry's own kebab-case skill-name grammar. */
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** Description used when the document carries no usable frontmatter. */
export const FALLBACK_DESCRIPTION =
  'Use when work touches the user\'s FlowUs workspace: searching, reading or editing pages, databases, mind maps and files through the flowus_* tools.';

/** What the loaded body resolves its relative references against. */
const RESOURCE_BASE = Object.freeze({
  kind: 'opaque',
  description: 'The FlowUs workspace, reached through the mcp__flowus__* tools; there are no files relative to this document.',
});

/**
 * Strip one optional pair of matching quotes from a frontmatter scalar.
 * @param {string} value
 * @returns {string}
 */
function unquote(value) {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return value.slice(1, -1);
  }
  return value;
}

/**
 * Split a skill document into its frontmatter metadata and its instruction body.
 *
 * Only the flat `key: value` subset the shipped document uses is understood;
 * anything else is left in place rather than guessed at. A document without
 * frontmatter yields the whole text as the body and empty metadata, which the
 * caller falls back from.
 * @param {unknown} text - the raw Markdown document.
 * @returns {{ name: string, description: string, whenToUse?: string, content: string }}
 */
export function parseSkillDocument(text) {
  const source = typeof text === 'string' ? text : '';
  const match = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(source);
  if (match === null) return { name: '', description: '', content: source.trim() };
  /** @type {Record<string, string>} */
  const fields = {};
  for (const line of match[1].split(/\r?\n/u)) {
    const pair = /^([A-Za-z][A-Za-z0-9_-]*)\s*:\s*(.*)$/u.exec(line);
    if (pair === null) continue;
    fields[pair[1]] = unquote(pair[2].trim());
  }
  const whenToUse = fields.whenToUse !== undefined && fields.whenToUse.length > 0 ? fields.whenToUse : undefined;
  return {
    name: fields.name ?? '',
    description: fields.description ?? '',
    ...(whenToUse === undefined ? {} : { whenToUse }),
    content: source.slice(match[0].length).trim(),
  };
}

/**
 * Read and parse the shipped document.
 * @param {(message: string) => void} log - diagnostics sink.
 * @returns {{ name: string, description: string, whenToUse?: string, content: string } | undefined}
 */
export function loadSkillDocument(log) {
  let text;
  try {
    text = readFileSync(SKILL_URL, 'utf8');
  } catch (error) {
    log(`flowus: the shipped SKILL.md could not be read (${error instanceof Error ? error.message : String(error)}); no skill is registered`);
    return undefined;
  }
  const parsed = parseSkillDocument(text);
  if (parsed.content.length === 0) {
    log('flowus: the shipped SKILL.md has no instruction body; no skill is registered');
    return undefined;
  }
  return parsed;
}

/**
 * Register the shipped skill on the host's skill registry.
 *
 * Registration is best-effort by design: a host without a skill service, an
 * older registry without `register()`, or a rejected duplicate must never keep
 * the FlowUs tools from loading.
 * @param {unknown} skills - the `ctx.skills` service, when the host provides one.
 * @param {{ log?: (message: string) => void }} [options]
 * @returns {(() => void) | undefined} the exact disposer, or `undefined` when nothing was registered.
 */
export function registerFlowusSkill(skills, options = {}) {
  const log = options.log ?? (() => {});
  const registry = /** @type {{ register?: (skill: object) => () => void } | undefined} */ (skills);
  if (registry === undefined || registry === null || typeof registry.register !== 'function') {
    log('flowus: this host exposes no skill registry; the shipped FlowUs skill was not registered');
    return undefined;
  }
  const document = loadSkillDocument(log);
  if (document === undefined) return undefined;
  const name = SKILL_NAME_PATTERN.test(document.name) ? document.name : SKILL_ID;
  const description = document.description.length > 0 ? document.description : FALLBACK_DESCRIPTION;
  const whenToUse = document.whenToUse;
  try {
    return registry.register({
      name,
      description,
      ...(whenToUse === undefined ? {} : { whenToUse }),
      source: SKILL_SOURCE,
      resourceBase: { ...RESOURCE_BASE },
      content: document.content,
    });
  } catch (error) {
    log(`flowus: registering the shipped skill failed: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  }
}
