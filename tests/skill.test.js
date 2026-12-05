/**
 * The shipped `SKILL.md` is registered with the host, not just stored.
 *
 * The document only helps if the model can see it, so these tests hold three
 * things: the frontmatter the registry reads, the body the model reads, and the
 * defensive behaviour that keeps a missing or rejecting registry from taking
 * the FlowUs tools offline with it.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  FALLBACK_DESCRIPTION,
  SKILL_ID,
  SKILL_SOURCE,
  loadSkillDocument,
  parseSkillDocument,
  registerFlowusSkill,
} from '../lib/skill.js';

const document = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8');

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
