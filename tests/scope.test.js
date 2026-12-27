/**
 * Tests for the per-conversation FlowUs page scope: sanitization, persistence
 * shape, target extraction, call decisions and result filtering.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MAX_SCOPE_PAGES,
  decideScopeCall,
  extractScopeTargetIds,
  filterFlowUsPayload,
  filterFlowUsValue,
  getScopePages,
  normalizeScopeDocument,
  sanitizeScopePages,
  scopePromptText,
  setScopePages,
} from '../lib/scope.js';

const PAGE_A = '11111111-1111-4111-8111-111111111111';
const PAGE_B = '22222222-2222-4222-8222-222222222222';
const PAGE_C = '33333333-3333-4333-8333-333333333333';

test('sanitizeScopePages keeps bounded page facts, drops unsafe urls and deduplicates', () => {
  const pages = sanitizeScopePages([
    { id: PAGE_A, title: '  Weekly report  ', type: 'page', url: 'https://flowus.cn/a', extra: 'drop' },
    { id: PAGE_A, title: 'duplicate' },
    { id: PAGE_B, title: '', url: 'javascript:alert(1)' },
    { id: '', title: 'no id' },
    null,
  ]);
  assert.deepEqual(pages, [
    { id: PAGE_A, title: 'Weekly report', type: 'page', url: 'https://flowus.cn/a' },
    { id: PAGE_B, title: PAGE_B },
  ]);
  const many = sanitizeScopePages(Array.from({ length: MAX_SCOPE_PAGES + 5 }, (_, i) => ({ id: `p-${i}`, title: `Page ${i}` })));
  assert.equal(many.length, MAX_SCOPE_PAGES);
});

test('scope documents normalize corrupt input and keep only non-empty sessions', () => {
  assert.deepEqual(normalizeScopeDocument(undefined), { version: 1, sessions: {} });
  assert.deepEqual(normalizeScopeDocument({ sessions: 'bad' }), { version: 1, sessions: {} });
  const doc = normalizeScopeDocument({
    sessions: {
      s1: { pages: [{ id: PAGE_A, title: 'A' }], updatedAt: '2026-12-22T00:00:00.000Z' },
      s2: { pages: [] },
      s3: { pages: [{ id: '' }] },
      '': { pages: [{ id: PAGE_B, title: 'B' }] },
    },
  });
  assert.deepEqual(Object.keys(doc.sessions), ['s1']);
  assert.deepEqual(getScopePages(doc, 's1'), [{ id: PAGE_A, title: 'A' }]);
  assert.deepEqual(getScopePages(doc, 'missing'), []);
});

test('setScopePages replaces, clears and preserves other sessions', () => {
  let doc = normalizeScopeDocument(undefined);
  doc = setScopePages(doc, 's1', [{ id: PAGE_A, title: 'A' }], '2026-12-22T00:00:00.000Z');
  doc = setScopePages(doc, 's2', [{ id: PAGE_B, title: 'B' }], '2026-12-22T00:01:00.000Z');
  assert.deepEqual(getScopePages(doc, 's1'), [{ id: PAGE_A, title: 'A' }]);
  assert.deepEqual(getScopePages(doc, 's2'), [{ id: PAGE_B, title: 'B' }]);
  doc = setScopePages(doc, 's1', [{ id: PAGE_C, title: 'C' }], '2026-12-22T00:02:00.000Z');
  assert.deepEqual(getScopePages(doc, 's1'), [{ id: PAGE_C, title: 'C' }]);
  doc = setScopePages(doc, 's1', []);
  assert.deepEqual(getScopePages(doc, 's1'), []);
  assert.deepEqual(getScopePages(doc, 's2'), [{ id: PAGE_B, title: 'B' }]);
});

test('extractScopeTargetIds finds page-like ids at any depth', () => {
  const ids = extractScopeTargetIds({
    page_id: PAGE_A,
    parent: { type: 'page_id', page_id: PAGE_B },
    body: { parent_id: PAGE_C, children: [{ block_id: 'block-1' }] },
    database_id: 'db-1',
    mind_map_id: 'mm-1',
    unrelated: { id: 'not-a-target' },
  });
  assert.deepEqual([...ids].sort(), [PAGE_A, PAGE_B, PAGE_C, 'block-1', 'db-1', 'mm-1'].sort());
});

test('decideScopeCall allows only selected targets and global/filter reads', () => {
  const allowed = new Set([PAGE_A]);
  assert.deepEqual(decideScopeCall('flowus_get_page', { page_id: PAGE_A }, allowed), { kind: 'allow' });
  assert.equal(decideScopeCall('flowus_get_page', { page_id: PAGE_B }, allowed).kind, 'deny');
  assert.equal(decideScopeCall('flowus_get_page', { page_id: PAGE_B }, new Set()).kind, 'deny', 'no selection means none selected');
  assert.match(decideScopeCall('flowus_get_page', { page_id: PAGE_B }, new Set()).reason, /都不选/u);
  assert.deepEqual(decideScopeCall('flowus_search_text', { query: 'x' }, new Set()), { kind: 'allow' });
  assert.deepEqual(decideScopeCall('flowus_get_space', {}, new Set()), { kind: 'allow' });
  assert.equal(decideScopeCall('flowus_create_page', { body: { title: 'x' } }, new Set()).kind, 'deny');
  assert.deepEqual(decideScopeCall('flowus_search_text', { query: 'x' }, allowed), { kind: 'allow' });
  assert.deepEqual(decideScopeCall('flowus_get_space', {}, allowed), { kind: 'allow' });
  assert.deepEqual(decideScopeCall('flowus_help', {}, allowed), { kind: 'allow' });
  assert.deepEqual(decideScopeCall('flowus_get_block_children', { block_id: PAGE_A }, allowed), { kind: 'allow' });
  assert.equal(decideScopeCall('flowus_get_block_children', { block_id: 'nested-block' }, allowed).kind, 'deny');
  assert.deepEqual(decideScopeCall('flowus_create_page', { body: { parent_id: PAGE_A } }, allowed), { kind: 'allow' });
  assert.equal(decideScopeCall('flowus_create_page', { body: { parent_id: PAGE_B } }, allowed).kind, 'deny');
  assert.equal(decideScopeCall('flowus_create_page', { body: { title: 'x' } }, allowed).kind, 'deny');
  assert.equal(decideScopeCall('flowus_fetch', { body: { page_id: PAGE_B } }, allowed).kind, 'deny');
  assert.equal(decideScopeCall('flowus_fetch', { body: {} }, allowed).kind, 'deny');
  assert.match(decideScopeCall('flowus_get_page', { page_id: PAGE_B }, allowed).reason, /页面范围/u);
});

test('scopePromptText tells the model the exact selected pages or that none are selected', () => {
  const none = scopePromptText([], true);
  assert.match(none, /都不选/u);
  assert.match(none, /拒绝访问任何 FlowUs 页面/u);
  const selected = scopePromptText([{ id: '11111111-1111-4111-8111-111111111111', title: 'Weekly report' }, { id: '22222222-2222-4222-8222-222222222222', title: 'Notes' }], true);
  assert.match(selected, /只允许访问以下 2 个所选页面/u);
  assert.match(selected, /Weekly report \[11111111-1111-4111-8111-111111111111\]/u);
  assert.match(selected, /Notes \[22222222-2222-4222-8222-222222222222\]/u);
  const unknown = scopePromptText([], false);
  assert.match(unknown, /默认都不选/u);
  assert.doesNotMatch(unknown, /当前会话没有选择/u);
});
test('filterFlowUsPayload filters list, search and workspace-directory results', () => {
  const allowed = new Set([PAGE_A]);
  const list = filterFlowUsPayload('flowus_search_text', { object: 'list', results: [{ id: PAGE_A, title: 'A' }, { id: PAGE_B, title: 'B' }], has_more: true }, allowed);
  assert.equal(list.ok, true);
  assert.deepEqual(list.payload.results, [{ id: PAGE_A, title: 'A' }]);
  assert.equal(list.payload.has_more, true);
  const array = filterFlowUsPayload('flowus_list_pages', [{ id: PAGE_A }, { id: PAGE_B }], allowed);
  assert.deepEqual(array.payload, [{ id: PAGE_A }]);
  const directory = filterFlowUsPayload('flowus_list_workspace_directory', {
    object: 'workspace_directory',
    favorites: { object: 'list', results: [{ id: PAGE_A }] },
    team: { object: 'list', results: [{ id: PAGE_B }] },
    shared: [{ id: PAGE_B }],
    private: { object: 'list', results: [{ id: PAGE_A }, { id: PAGE_B }] },
  }, allowed);
  assert.equal(directory.ok, true);
  assert.deepEqual(directory.payload.favorites.results, [{ id: PAGE_A }]);
  assert.deepEqual(directory.payload.team.results, []);
  assert.deepEqual(directory.payload.shared, []);
  assert.deepEqual(directory.payload.private.results, [{ id: PAGE_A }]);
  assert.equal(filterFlowUsPayload('flowus_search_text', { object: 'page', id: PAGE_A }, allowed).ok, false);
  const none = filterFlowUsPayload('flowus_search_text', { object: 'list', results: [{ id: PAGE_A }, { id: PAGE_B }] }, new Set());
  assert.equal(none.ok, true);
  assert.deepEqual(none.payload.results, []);
});

test('filterFlowUsValue rebuilds text, blocks and structuredContent from the filtered payload', () => {
  const allowed = new Set([PAGE_A]);
  const original = {
    text: JSON.stringify({ object: 'list', results: [{ id: PAGE_A }, { id: PAGE_B }] }),
    blocks: [{ type: 'text', text: 'unfiltered' }],
    structuredContent: { object: 'list', results: [{ id: PAGE_A }, { id: PAGE_B }] },
    isError: false,
  };
  const filtered = filterFlowUsValue('flowus_search_text', original, allowed);
  assert.equal(filtered.ok, true);
  assert.deepEqual(filtered.value.structuredContent.results, [{ id: PAGE_A }]);
  assert.deepEqual(JSON.parse(filtered.value.text).results, [{ id: PAGE_A }]);
  assert.deepEqual(filtered.value.blocks, [{ type: 'text', text: filtered.value.text }]);
  assert.equal(original.structuredContent.results.length, 2, 'the original value is not mutated');
  const textOnly = filterFlowUsValue('flowus_list_pages', { text: JSON.stringify([{ id: PAGE_A }, { id: PAGE_B }]), blocks: [], isError: false }, allowed);
  assert.equal(textOnly.ok, true);
  assert.deepEqual(textOnly.value.structuredContent, [{ id: PAGE_A }]);
  assert.equal(filterFlowUsValue('flowus_search_text', { text: 'not json', blocks: [], isError: false }, allowed).ok, false);
});