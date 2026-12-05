import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileToolPattern, createToolFilter, partitionTools } from '../lib/tool-filter.js';

test('an empty or absent pattern list hides nothing', () => {
  const none = createToolFilter([]);
  assert.equal(none({ publicName: 'mcp__flowus__move_page', rawName: 'flowus_move_page' }), false);
  assert.equal(createToolFilter(undefined)({ publicName: 'x', rawName: 'y' }), false);
  assert.equal(createToolFilter(['', '   '])({ publicName: 'x', rawName: 'y' }), false);
});

test('an exact public or raw name is matched', () => {
  const filter = createToolFilter(['mcp__flowus__move_page', 'flowus_delete_page']);
  assert.equal(filter({ publicName: 'mcp__flowus__move_page', rawName: 'flowus_move_page' }), true);
  assert.equal(filter({ publicName: 'mcp__flowus__delete_page', rawName: 'flowus_delete_page' }), true);
  assert.equal(filter({ publicName: 'mcp__flowus__get_page', rawName: 'flowus_get_page' }), false);
});

test('a trailing wildcard matches a family of tools', () => {
  const filter = createToolFilter(['flowus_delete*']);
  assert.equal(filter({ publicName: 'mcp__flowus__delete_page', rawName: 'flowus_delete_page' }), true);
  assert.equal(filter({ publicName: 'mcp__flowus__delete_block', rawName: 'flowus_delete_block' }), true);
  assert.equal(filter({ publicName: 'mcp__flowus__get_page', rawName: 'flowus_get_page' }), false);
});

test('a wildcard in the middle and the public namespace both work', () => {
  const filter = createToolFilter(['mcp__flowus__*_page']);
  assert.equal(filter({ publicName: 'mcp__flowus__update_page', rawName: 'flowus_update_page' }), true);
  assert.equal(filter({ publicName: 'mcp__flowus__list_databases', rawName: 'flowus_list_databases' }), false);
});

test('matching is case-insensitive and trimmed', () => {
  const filter = createToolFilter(['  FLOWUS_MOVE_*  ']);
  assert.equal(filter({ publicName: 'mcp__flowus__move_page', rawName: 'flowus_move_page' }), true);
});

test('a literal pattern is never interpreted as a regular expression', () => {
  const filter = createToolFilter(['flowus.a*']);
  assert.equal(filter({ publicName: 'p', rawName: 'flowusXapi' }), false);
  assert.equal(filter({ publicName: 'p', rawName: 'flowus.api' }), true);
  // A bracket expression would match a single character if it were live.
  const brackets = createToolFilter(['[abc]']);
  assert.equal(brackets({ publicName: 'a', rawName: 'x' }), false);
  assert.equal(brackets({ publicName: '[abc]', rawName: 'x' }), true);
});

test('an unparseable pattern is ignored rather than thrown', () => {
  assert.equal(compileToolPattern(42), undefined);
  // A bare wildcard is legal and matches every tool name.
  assert.equal(compileToolPattern('*').test('anything'), true);
  const filter = createToolFilter([undefined, null, 7, 'flowus_get_page']);
  assert.equal(filter({ publicName: 'mcp__flowus__get_page', rawName: 'flowus_get_page' }), true);
});

test('a generation is partitioned into what is published and what is hidden', () => {
  const built = [
    { publicName: 'mcp__flowus__get_page', rawName: 'flowus_get_page' },
    { publicName: 'mcp__flowus__delete_page', rawName: 'flowus_delete_page' },
    { publicName: 'mcp__flowus__move_page', rawName: 'flowus_move_page' },
  ];
  const { kept, disabled } = partitionTools(built, createToolFilter(['flowus_delete*', 'flowus_move*']));
  assert.deepEqual(kept.map((tool) => tool.rawName), ['flowus_get_page']);
  assert.deepEqual(disabled.map((tool) => tool.rawName), ['flowus_delete_page', 'flowus_move_page']);
});
