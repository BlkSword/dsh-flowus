/**
 * Tool visibility policy for one published generation.
 *
 * `maxTools` used to be the only way to keep a tool away from the model, which
 * is unusable for a FlowUs workspace: the server publishes 40-odd tools and a
 * user who only reads pages should not carry the delete and move tools in the
 * schema block. A pattern matches either the model-facing name
 * (`mcp__flowus__move_page`) or the server's raw name (`flowus_move_page`), and
 * `*` matches any run of characters, so `flowus_delete*` and
 * `mcp__flowus__*_page` both do what they read like.
 *
 * Patterns are anchored and case-insensitive; every other character is literal,
 * so a dotted or bracketed tool name cannot accidentally become a regex.
 *
 * @module dsh-flowus/tool-filter
 */

/** Characters that are special in a regular expression. */
const REGEX_SPECIALS = /[.*+?^${}()|[\]\\]/gu;

/**
 * Compile one pattern into an anchored regular expression.
 * @param {string} pattern - a literal name, optionally with `*` wildcards.
 * @returns {RegExp | undefined} the matcher, or `undefined` for an empty pattern.
 */
export function compileToolPattern(pattern) {
  if (typeof pattern !== 'string') return undefined;
  const trimmed = pattern.trim();
  if (trimmed.length === 0) return undefined;
  const escaped = trimmed.replace(REGEX_SPECIALS, (character) => `\\${character}`).replace(/\\\*/gu, '.*');
  try {
    return new RegExp(`^${escaped}$`, 'iu');
  } catch {
    return undefined;
  }
}

/**
 * Build a predicate answering whether one tool is hidden from the model.
 *
 * A tool is hidden when any pattern matches its public name or its raw name.
 * An empty or absent pattern list hides nothing, and an unparseable pattern is
 * ignored rather than throwing during activation.
 * @param {readonly string[] | undefined} patterns - configured `disabledTools`.
 * @returns {(names: { publicName: string, rawName: string }) => boolean}
 */
export function createToolFilter(patterns) {
  const compiled = (Array.isArray(patterns) ? patterns : [])
    .map((pattern) => compileToolPattern(pattern))
    .filter((matcher) => matcher !== undefined);
  if (compiled.length === 0) return () => false;
  return ({ publicName, rawName }) =>
    compiled.some((matcher) => matcher.test(publicName) || matcher.test(rawName));
}

/**
 * Split one generation into what is published and what the filter removed.
 * @template {{ publicName: string, rawName: string }} T
 * @param {T[]} tools - the definitions built for this generation.
 * @param {(names: { publicName: string, rawName: string }) => boolean} isDisabled
 * @returns {{ kept: T[], disabled: T[] }}
 */
export function partitionTools(tools, isDisabled) {
  /** @type {T[]} */
  const kept = [];
  /** @type {T[]} */
  const disabled = [];
  for (const tool of tools) (isDisabled(tool) ? disabled : kept).push(tool);
  return { kept, disabled };
}
