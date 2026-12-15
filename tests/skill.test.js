/**
 * The shipped skills are registered with the host, not just stored.
 *
 * The documents only help if the model can see them, so these tests hold four
 * things: the frontmatter the registry reads, the bodies the model reads, the
 * workflow recipes being complete enough to point at the right tools, and the
 * defensive behaviour that keeps a missing or rejecting registry — or one bad
 * document — from taking the FlowUs tools offline with it.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FALLBACK_DESCRIPTION,
  SKILL_ID,
  SKILL_MANIFEST,
  SKILL_SOURCE,
  WORKFLOW_SKILL_IDS,
  loadBundledSkills,
  loadSkillDocument,
  parseSkillDocument,
  registerFlowusSkill,
  registerFlowusSkills,
} from '../lib/skill.js';

const document = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');

const KEBAB_CASE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const EXPECTED_IDS = [SKILL_ID, ...WORKFLOW_SKILL_IDS];

/** A skill registry stand-in that records what was registered. */
function fakeRegistry() {
  /** @type {any[]} */
  const registered = [];
  return {
    registered,
    register(skill) {
      registered.push(skill);
      return () => {
        const index = registered.indexOf(skill);
        if (index >= 0) registered.splice(index, 1);
      };
    },
  };
}

/** The parsed bundled documents, keyed by skill name. */
function bundledDocuments() {
  const docs = new Map();
  for (const doc of loadBundledSkills(() => {})) docs.set(doc.name, doc);
  return docs;
}

/** The raw text of one manifest entry, read relative to the package root. */
function rawDocument(entry) {
  return readFileSync(new URL('../' + entry.path, import.meta.url), 'utf8');
}

test('the shipped document parses into the metadata the registry reads', () => {
  const parsed = parseSkillDocument(document);
  assert.equal(parsed.name, SKILL_ID);
  assert.match(parsed.description, /FlowUs workspace/u);
  assert.match(parsed.whenToUse ?? '', /FlowUs/u);
});

test('the body keeps the instructions and drops the frontmatter', () => {
  const parsed = parseSkillDocument(document);
  assert.match(parsed.content, /^# FlowUs workspace/u);
  assert.match(parsed.content, /flowus_help/u);
  assert.match(parsed.content, /one at a time/iu);
  assert.ok(!parsed.content.includes('name: flowus'), 'frontmatter must not reach the model');
});

test('a document without frontmatter is body-only, and CRLF is tolerated', () => {
  const bare = parseSkillDocument('# Just words\n\nbody');
  assert.equal(bare.name, '');
  assert.equal(bare.content, '# Just words\n\nbody');
  const crlf = parseSkillDocument('---\r\nname: x\r\ndescription: y\r\n---\r\n\r\nbody\r\n');
  assert.equal(crlf.name, 'x');
  assert.equal(crlf.description, 'y');
  assert.equal(crlf.content, 'body');
});

test('quoted frontmatter values are unquoted, bare ones are kept', () => {
  const parsed = parseSkillDocument('---\nname: "quoted name"\ndescription: plain\n---\nbody');
  assert.equal(parsed.name, 'quoted name');
  assert.equal(parsed.description, 'plain');
});

test('registration carries the source, the resource base and the body', () => {
  const registry = fakeRegistry();
  const logs = [];
  const dispose = registerFlowusSkill(registry, { log: (message) => logs.push(message) });
  try {
    assert.equal(typeof dispose, 'function');
    assert.equal(registry.registered.length, 1);
    const [skill] = registry.registered;
    assert.equal(skill.name, SKILL_ID);
    assert.equal(skill.source, SKILL_SOURCE);
    assert.equal(skill.resourceBase.kind, 'opaque');
    assert.match(skill.content, /^# FlowUs workspace/u);
    assert.deepEqual(logs, [], 'a successful registration is silent');
  } finally {
    dispose?.();
  }
  assert.equal(registry.registered.length, 0, 'the disposer withdraws the skill');
});

test('a host without a skill registry is told so, not failed through', () => {
  const logs = [];
  assert.equal(registerFlowusSkill(undefined, { log: (message) => logs.push(message) }), undefined);
  assert.equal(registerFlowusSkill({}, { log: (message) => logs.push(message) }), undefined);
  assert.equal(logs.filter((message) => /no skill registry/u.test(message)).length, 2);
});

test('a rejecting registry is contained', () => {
  const logs = [];
  const registry = {
    register() {
      throw new Error('duplicate skill');
    },
  };
  const dispose = registerFlowusSkill(registry, { log: (message) => logs.push(message) });
  assert.equal(dispose, undefined);
  assert.match(logs.join('\n'), /duplicate skill/u);
});

test('the document loads from the package root, not the working directory', () => {
  const logs = [];
  const parsed = loadSkillDocument((message) => logs.push(message));
  assert.ok(parsed, logs.join('\n'));
  assert.equal(parsed?.name, 'flowus');
});

test('the fallback description names the tools the skill is about', () => {
  assert.match(FALLBACK_DESCRIPTION, /flowus_/u);
});

test('the manifest lists the core skill first, then every workflow', () => {
  assert.deepEqual(EXPECTED_IDS, ['flowus', 'flowus-weekly-report', 'flowus-meeting-notes', 'flowus-trash-restore']);
  assert.deepEqual(SKILL_MANIFEST.map((entry) => entry.id), EXPECTED_IDS);
  assert.equal(SKILL_MANIFEST[0].path, 'SKILL.md');
  assert.equal(new Set(EXPECTED_IDS).size, EXPECTED_IDS.length, 'skill ids are unique');
  assert.ok(Object.isFrozen(SKILL_MANIFEST), 'the manifest cannot be mutated by a caller');
  assert.ok(Object.isFrozen(WORKFLOW_SKILL_IDS), 'the workflow id list cannot be mutated by a caller');
  for (const entry of SKILL_MANIFEST) {
    assert.ok(rawDocument(entry).trim().length > 0, entry.path + ' exists and is not empty');
  }
});

test('every bundled document loads, parses and is uniquely named', () => {
  const logs = [];
  const docs = loadBundledSkills((message) => logs.push(message));
  assert.deepEqual(logs, [], 'a clean load is silent');
  assert.equal(docs.length, SKILL_MANIFEST.length);
  assert.deepEqual(docs.map((doc) => doc.name), EXPECTED_IDS, 'the core skill loads first');
  assert.equal(new Set(docs.map((doc) => doc.name)).size, docs.length, 'names are unique');
  for (const doc of docs) {
    assert.match(doc.name, KEBAB_CASE, doc.name + ' is kebab-case');
    assert.ok(doc.description.length > 0, doc.name + ' has a description');
    assert.ok((doc.whenToUse ?? '').length > 0, doc.name + ' has whenToUse');
    assert.ok(doc.content.length > 0, doc.name + ' has an instruction body');
    assert.match(doc.content, /^# /u, doc.name + ' body starts with a heading');
    assert.doesNotMatch(doc.content, /^(?:name|description|whenToUse):/mu, doc.name + ' keeps frontmatter out of the body');
  }
  for (const entry of SKILL_MANIFEST.slice(1)) {
    const lines = rawDocument(entry).trimEnd().split(/\r?\n/u).length;
    assert.ok(lines <= 90, entry.path + ' stays concise (' + lines + ' lines)');
  }
});

test('each workflow body names the tools its recipe depends on', () => {
  const docs = bundledDocuments();
  assert.deepEqual([...docs.keys()], EXPECTED_IDS);

  const weekly = docs.get('flowus-weekly-report')?.content ?? '';
  assert.match(weekly, /# FlowUs weekly report/u);
  for (const tool of [
    'flowus_help',
    'flowus_search_text',
    'flowus_list_workspace_directory',
    'flowus_list_pages',
    'flowus_get_database',
    'flowus_query_database',
    'flowus_get_page_markdown',
    'flowus_fetch',
    'flowus_create_page',
    'flowus_append_block_children',
  ]) {
    assert.ok(weekly.includes(tool), 'weekly report mentions ' + tool);
  }
  assert.match(weekly, /one at a time/iu);
  assert.match(weekly, /IDs come from reads/iu);
  assert.match(weekly, /confirm/iu);
  assert.match(weekly, /parent/iu);
  assert.match(weekly, /idempotency_key/u);
  assert.match(weekly, /has_more/u);
  assert.match(weekly, /Summary/u);
  assert.match(weekly, /Progress/u);
  assert.match(weekly, /Sources and gaps/u);

  const meeting = docs.get('flowus-meeting-notes')?.content ?? '';
  assert.match(meeting, /# FlowUs meeting notes/u);
  for (const tool of [
    'flowus_help',
    'flowus_search_text',
    'flowus_list_pages',
    'flowus_get_database',
    'flowus_create_page',
    'flowus_append_block_children',
    'flowus_get_page_markdown',
    'flowus_query_database',
    'flowus_mutate_database',
    'flowus_edit_page_text',
    'flowus_update_block',
  ]) {
    assert.ok(meeting.includes(tool), 'meeting notes mentions ' + tool);
  }
  assert.match(meeting, /one at a time/iu);
  assert.match(meeting, /IDs come from reads/iu);
  assert.match(meeting, /Summary/u);
  assert.match(meeting, /Decisions/u);
  assert.match(meeting, /Action items/u);
  assert.match(meeting, /to_do/u);
  assert.match(meeting, /confirm/iu);
  assert.match(meeting, /Parent:/u);
  assert.match(meeting, /Title:/u);

  const trash = docs.get('flowus-trash-restore')?.content ?? '';
  assert.match(trash, /# FlowUs trash and restore/u);
  for (const tool of [
    'flowus_trash_page',
    'flowus_trash_block',
    'flowus_restore_page',
    'flowus_restore_block',
    'flowus_get_page',
    'flowus_get_block',
    'flowus_fetch',
  ]) {
    assert.ok(trash.includes(tool), 'trash restore names ' + tool);
  }
  for (const tool of [
    'flowus_update_page',
    'flowus_update_block',
    'flowus_edit_page_text',
    'flowus_mutate_database',
    'flowus_update_database_view',
    'flowus_move_page',
  ]) {
    assert.ok(trash.includes(tool), 'trash restore warns about overwrite tool ' + tool);
  }
  assert.match(trash, /soft delete|soft-delete/iu);
  assert.match(trash, /parent or any ancestor is still in trash/u);
  assert.match(trash, /version history/iu);
  assert.match(trash, /confirm/iu);
  assert.ok(trash.includes('there are no `flowus_delete*` tools'), 'the stale delete name is corrected');
  // The stale delete name may only appear in the sentence that corrects it.
  const trashDeleteLines = trash.split('\n').filter((line) => line.includes('flowus_delete'));
  assert.ok(trashDeleteLines.length > 0);
  for (const line of trashDeleteLines) assert.match(line, /\bno\b/iu, 'flowus_delete only appears in a correction: ' + line);
});

test('the core skill documents trash, restore, overwrite risk and the host upload path', () => {
  const body = parseSkillDocument(document).content;
  assert.match(body, /## Trash and restore/u);
  for (const tool of ['flowus_trash_page', 'flowus_trash_block', 'flowus_restore_page', 'flowus_restore_block']) {
    assert.ok(body.includes(tool), 'core skill names ' + tool);
  }
  assert.match(body, /soft delete/iu);
  assert.match(body, /Restore needs the parent out of trash/u);
  assert.match(body, /parent or any ancestor is still in trash/u);
  for (const tool of [
    'flowus_update_page',
    'flowus_update_block',
    'flowus_edit_page_text',
    'flowus_mutate_database',
    'flowus_update_database_view',
    'flowus_move_page',
  ]) {
    assert.ok(body.includes(tool), 'core skill warns about overwrite tool ' + tool);
  }
  assert.match(body, /no version history/iu);
  assert.match(body, /restore tools cannot/u);

  assert.match(body, /## Files, media and mind maps/u);
  assert.ok(body.includes('/flowus upload <page_id>'), 'the host upload command is named');
  assert.match(body, /composer/u);
  assert.match(body, /whole transaction/u);
  assert.match(body, /flowus_create_file_upload/u);
  assert.match(body, /flowus_append_hosted_file/u);
  assert.match(body, /do not handle the upload URL/iu);

  assert.match(body, /Look up a tool's arguments before calling it/u);
  assert.match(body, /one at a time/iu);
  assert.match(body, /Bind every ID from something you read/u);
  assert.match(body, /confirm anything destructive/iu);
  for (const id of WORKFLOW_SKILL_IDS) assert.ok(body.includes(id), 'core skill points at ' + id);

  assert.ok(body.includes('there are no `flowus_delete*` tools'), 'the stale delete name is corrected');
  const deleteLines = body.split('\n').filter((line) => line.includes('flowus_delete'));
  assert.ok(deleteLines.length > 0);
  for (const line of deleteLines) assert.match(line, /\bno\b/iu, 'flowus_delete only appears in a correction: ' + line);
});

test('registerFlowusSkills registers every bundled skill with the bundled origin', () => {
  const registry = fakeRegistry();
  const logs = [];
  const result = registerFlowusSkills(registry, { log: (message) => logs.push(message) });
  const docs = bundledDocuments();
  try {
    assert.deepEqual(result.names, EXPECTED_IDS);
    assert.deepEqual(result.errors, []);
    assert.deepEqual(logs, [], 'a successful registration is silent');
    assert.equal(registry.registered.length, EXPECTED_IDS.length);
    assert.equal(typeof result.dispose, 'function');
    for (const skill of registry.registered) {
      assert.equal(skill.source, SKILL_SOURCE);
      assert.equal(skill.resourceBase.kind, 'opaque');
      assert.match(skill.resourceBase.description, /mcp__flowus__/u);
      assert.ok(skill.description.length > 0, skill.name + ' carries a description');
      assert.ok((skill.whenToUse ?? '').length > 0, skill.name + ' carries whenToUse');
      assert.equal(skill.content, docs.get(skill.name)?.content, skill.name + ' carries its own body');
    }
  } finally {
    result.dispose();
  }
  assert.equal(registry.registered.length, 0, 'the disposer withdraws every skill');
  result.dispose();
  assert.equal(registry.registered.length, 0, 'disposing twice is harmless');
});

test('one rejected skill does not stop the others, and the failure is reported', () => {
  const rejectedName = 'flowus-meeting-notes';
  const registered = [];
  const logs = [];
  const registry = {
    register(skill) {
      if (skill.name === rejectedName) throw new Error('duplicate skill: ' + skill.name);
      registered.push(skill);
      return () => {
        const index = registered.indexOf(skill);
        if (index >= 0) registered.splice(index, 1);
      };
    },
  };
  const result = registerFlowusSkills(registry, { log: (message) => logs.push(message) });
  try {
    assert.deepEqual(result.names, ['flowus', 'flowus-weekly-report', 'flowus-trash-restore']);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /flowus-meeting-notes/u);
    assert.match(result.errors[0], /duplicate skill/u);
    assert.match(logs.join('\n'), /duplicate skill/u);
    assert.deepEqual(registered.map((skill) => skill.name), result.names, 'the rejected skill is not registered');
  } finally {
    result.dispose();
  }
  assert.equal(registered.length, 0, 'the disposer withdraws the skills that did register');
});

test('a failure on the core skill still registers the workflows', () => {
  const registered = [];
  const registry = {
    register(skill) {
      if (skill.name === SKILL_ID) throw new Error('core rejected');
      registered.push(skill);
      return () => {
        const index = registered.indexOf(skill);
        if (index >= 0) registered.splice(index, 1);
      };
    },
  };
  const result = registerFlowusSkills(registry);
  try {
    assert.deepEqual(result.names, WORKFLOW_SKILL_IDS);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0], /core rejected/u);
  } finally {
    result.dispose();
  }
  assert.equal(registered.length, 0);
});

test('a host without a skill registry gets an empty multi-skill result and a log line', () => {
  const logs = [];
  for (const host of [undefined, null, {}, { register: 'not-a-function' }]) {
    const result = registerFlowusSkills(host, { log: (message) => logs.push(message) });
    assert.deepEqual(result.names, []);
    assert.deepEqual(result.errors, []);
    assert.equal(typeof result.dispose, 'function');
    result.dispose();
  }
  assert.equal(logs.filter((message) => /no skill registry/u.test(message)).length, 4);
});

test('a disposer that throws does not strand the remaining skills', () => {
  const live = new Set();
  const logs = [];
  const registry = {
    register(skill) {
      live.add(skill.name);
      if (skill.name === 'flowus-weekly-report') {
        return () => {
          live.delete(skill.name);
          throw new Error('release failed');
        };
      }
      return () => live.delete(skill.name);
    },
  };
  const result = registerFlowusSkills(registry, { log: (message) => logs.push(message) });
  assert.equal(live.size, EXPECTED_IDS.length);
  result.dispose();
  assert.equal(live.size, 0, 'the other disposers still ran');
  assert.match(logs.join('\n'), /release failed/u);
});
