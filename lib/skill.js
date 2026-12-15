/**
 * Ship the plugin's own FlowUs skills with the plugin.
 *
 * `SKILL.md` at the package root is the operating manual for the `flowus_*`
 * tools: look the arguments up before calling, one call at a time, bind every
 * ID to something that was actually read. It used to be repository
 * documentation that the installed package did not contain, so an agent could
 * only follow those rules if a human happened to copy the file into
 * `<DSH_HOME>/skills`.
 *
 * The focused workflows under `skills/<id>/SKILL.md` ship the same way: they
 * repeat the operating rules and add a step-by-step recipe for a recurring
 * task. Every document uses the same flat frontmatter (`name`, `description`,
 * `whenToUse`), so one parser and one registration path carry all of them.
 *
 * When the host exposes a skill registry (`ctx.skills`), the plugin registers
 * the documents as runtime skills, so installing the plugin is enough for the
 * model to see them. The registry ranks a project skill above a runtime one, so
 * a workspace can still override any of them by writing its own skill with the
 * same name.
 *
 * @module dsh-flowus/skill
 */

import { readFileSync } from 'node:fs';

/** The skill id the model addresses and the registry deduplicates on. */
export const SKILL_ID = 'flowus';

/** Origin bucket reported for the shipped copies: they travel with the package. */
export const SKILL_SOURCE = 'bundled';

/** Locator for the shipped core document. */
const SKILL_URL = new URL('../SKILL.md', import.meta.url);

/** Package root, against which every manifest path resolves. */
const SKILL_ROOT_URL = new URL('../', import.meta.url);

/** The registry's own kebab-case skill-name grammar. */
const SKILL_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;

/** Description used when the document carries no usable frontmatter. */
export const FALLBACK_DESCRIPTION =
  'Use when work touches the user\'s FlowUs workspace: searching, reading or editing pages, databases, mind maps and files through the flowus_* tools.';

/**
 * Ids of the focused workflow skills, in the order they are loaded and
 * registered. The core `flowus` routing skill always comes first.
 */
export const WORKFLOW_SKILL_IDS = Object.freeze([
  'flowus-weekly-report',
  'flowus-meeting-notes',
  'flowus-trash-restore',
]);

/** Manifest entry for the core routing skill. */
const CORE_SKILL = Object.freeze({ id: SKILL_ID, path: 'SKILL.md' });

/**
 * Every bundled skill document: the core routing skill first, then the
 * workflows. `path` is relative to the package root.
 * @type {ReadonlyArray<{ id: string, path: string }>}
 */
export const SKILL_MANIFEST = Object.freeze([
  CORE_SKILL,
  ...WORKFLOW_SKILL_IDS.map((id) => Object.freeze({ id, path: `skills/${id}/SKILL.md` })),
]);

/** What the loaded body resolves its relative references against. */
const RESOURCE_BASE = Object.freeze({
  kind: 'opaque',
  description: 'The FlowUs workspace, reached through the mcp__flowus__* tools; there are no files relative to this document.',
});

/**
 * @typedef {{ name: string, description: string, whenToUse?: string, content: string }} ParsedSkillDocument
 * @typedef {{ dispose: () => void, names: string[], errors: string[] }} SkillRegistrationResult
 * @typedef {{ id: string, document?: ParsedSkillDocument, error?: string }} LoadedSkillEntry
 */

/**
 * Render an error for a log line without assuming it is an `Error`.
 * @param {unknown} error
 * @returns {string}
 */
function describeError(error) {
  return error instanceof Error ? error.message : String(error);
}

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
 * Only the flat `key: value` subset the shipped documents use is understood;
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
 * Read and parse the shipped core document.
 * @param {(message: string) => void} log - diagnostics sink.
 * @returns {{ name: string, description: string, whenToUse?: string, content: string } | undefined}
 */
export function loadSkillDocument(log) {
  let text;
  try {
    text = readFileSync(SKILL_URL, 'utf8');
  } catch (error) {
    log(`flowus: the shipped SKILL.md could not be read (${describeError(error)}); no skill is registered`);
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
 * Read and parse one document named in the bundled manifest.
 * @param {{ id: string, path: string }} descriptor
 * @param {(message: string) => void} log - diagnostics sink.
 * @returns {LoadedSkillEntry}
 */
function readBundledSkill(descriptor, log) {
  let text;
  try {
    text = readFileSync(new URL(descriptor.path, SKILL_ROOT_URL), 'utf8');
  } catch (error) {
    const message = `flowus: the bundled skill "${descriptor.id}" could not be read (${describeError(error)}); it is skipped`;
    log(message);
    return { id: descriptor.id, error: message };
  }
  const parsed = parseSkillDocument(text);
  if (parsed.content.length === 0) {
    const message = `flowus: the bundled skill "${descriptor.id}" has no instruction body; it is skipped`;
    log(message);
    return { id: descriptor.id, error: message };
  }
  return { id: descriptor.id, document: parsed };
}

/**
 * Read and parse every bundled skill document, best-effort.
 *
 * A missing or unreadable document is logged and skipped; it never prevents the
 * remaining documents from loading. The core `flowus` document is first, then
 * the workflow skills in manifest order.
 * @param {(message: string) => void} [log] - diagnostics sink.
 * @returns {ParsedSkillDocument[]} the documents that loaded, in manifest order.
 */
export function loadBundledSkills(log = () => {}) {
  /** @type {ParsedSkillDocument[]} */
  const documents = [];
  for (const descriptor of SKILL_MANIFEST) {
    const loaded = readBundledSkill(descriptor, log);
    if (loaded.document !== undefined) documents.push(loaded.document);
  }
  return documents;
}

/**
 * Build the registration payload for one parsed document.
 *
 * A missing or malformed frontmatter name falls back to the manifest id, and an
 * empty description falls back to the shared description, so a damaged workflow
 * can never register an unnamed or description-less skill.
 * @param {{ id: string, path: string }} descriptor
 * @param {ParsedSkillDocument} document
 */
function buildRegistration(descriptor, document) {
  const name = SKILL_NAME_PATTERN.test(document.name) ? document.name : descriptor.id;
  const description = document.description.length > 0 ? document.description : FALLBACK_DESCRIPTION;
  const whenToUse = document.whenToUse;
  return {
    name,
    description,
    ...(whenToUse === undefined ? {} : { whenToUse }),
    source: SKILL_SOURCE,
    resourceBase: { ...RESOURCE_BASE },
    content: document.content,
  };
}

/**
 * Pick the registration function out of a host service, when the host has one.
 * @param {unknown} skills - the `ctx.skills` service, when the host provides one.
 * @returns {{ register: (skill: object) => (() => void) | undefined } | undefined}
 */
function resolveRegistry(skills) {
  const registry = /** @type {{ register?: (skill: object) => (() => void) | undefined } | null | undefined} */ (skills);
  if (registry === undefined || registry === null || typeof registry.register !== 'function') return undefined;
  return /** @type {{ register: (skill: object) => (() => void) | undefined }} */ (registry);
}

/**
 * Register every bundled skill on the host's skill registry, best-effort.
 *
 * Registration is best-effort by design: a host without a skill service, a
 * document that cannot be read, or one rejected duplicate must never keep the
 * remaining skills — or the FlowUs tools — from loading. The returned
 * `dispose()` withdraws every registration that succeeded and is idempotent.
 * @param {unknown} skills - the `ctx.skills` service, when the host provides one.
 * @param {{ log?: (message: string) => void }} [options]
 * @returns {SkillRegistrationResult} registered names, per-skill errors, and the disposer.
 */
export function registerFlowusSkills(skills, options = {}) {
  const log = options.log ?? (() => {});
  /** @type {SkillRegistrationResult} */
  const result = { dispose: () => {}, names: [], errors: [] };
  const registry = resolveRegistry(skills);
  if (registry === undefined) {
    log('flowus: this host exposes no skill registry; the bundled FlowUs skills were not registered');
    return result;
  }
  /** @type {Array<() => void>} */
  const disposers = [];
  /** @type {Set<string>} */
  const registered = new Set();
  let disposed = false;
  result.dispose = () => {
    if (disposed) return;
    disposed = true;
    while (disposers.length > 0) {
      const release = disposers.pop();
      if (release === undefined) continue;
      try {
        release();
      } catch (error) {
        log(`flowus: releasing a bundled skill registration failed: ${describeError(error)}`);
      }
    }
  };
  for (const descriptor of SKILL_MANIFEST) {
    const loaded = readBundledSkill(descriptor, log);
    if (loaded.document === undefined) {
      if (loaded.error !== undefined) result.errors.push(loaded.error);
      continue;
    }
    const registration = buildRegistration(descriptor, loaded.document);
    if (registered.has(registration.name)) {
      const message = `flowus: the bundled skill "${descriptor.id}" resolves to the duplicate name "${registration.name}"; it is skipped`;
      log(message);
      result.errors.push(message);
      continue;
    }
    try {
      const release = registry.register(registration);
      if (typeof release === 'function') disposers.push(release);
      registered.add(registration.name);
      result.names.push(registration.name);
    } catch (error) {
      const message = `flowus: registering the bundled skill "${registration.name}" failed: ${describeError(error)}`;
      log(message);
      result.errors.push(message);
    }
  }
  return result;
}

/**
 * Register the shipped core `flowus` skill on the host's skill registry.
 *
 * Legacy single-skill entry point, kept for callers that only want the routing
 * manual (and for hosts wiring the skill before the workflow skills existed).
 * New callers should use {@link registerFlowusSkills}, which adds the workflows
 * and reports what registered.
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
  const registry = resolveRegistry(skills);
  if (registry === undefined) {
    log('flowus: this host exposes no skill registry; the shipped FlowUs skill was not registered');
    return undefined;
  }
  const document = loadSkillDocument(log);
  if (document === undefined) return undefined;
  const registration = buildRegistration(CORE_SKILL, document);
  try {
    const dispose = registry.register(registration);
    return typeof dispose === 'function' ? dispose : undefined;
  } catch (error) {
    log(`flowus: registering the shipped skill failed: ${describeError(error)}`);
    return undefined;
  }
}
