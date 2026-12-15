import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  DEFAULT_DANGEROUS_TOOLS,
  FLOWUS_READ_ONLY_CODE,
  FLOWUS_WRITE_APPROVAL_CODE,
  WRITE_APPROVAL_MODES,
  createWritePolicy,
  normalizeWriteApproval,
} from '../lib/tool-policy.js';

/** One FlowUs tool call as the pre-execute pipeline sees it. */
const call = (overrides = {}) => ({
  publicName: 'mcp__flowus__mcp_placeholder',
  rawName: 'update_page',
  readOnly: false,
  hasAgent: true,
  ...overrides,
});

test('the default policy allows every call', () => {
  const policy = createWritePolicy();
  assert.equal(policy.readOnly, false);
  assert.equal(policy.writeApproval, 'off');
  assert.deepEqual(policy.dangerousTools, [...DEFAULT_DANGEROUS_TOOLS]);
  assert.equal(policy.decide(call()).kind, 'allow');
  assert.equal(policy.decide(call({ readOnly: true, rawName: 'get_page' })).kind, 'allow');
});

test('unknown or missing modes normalize to off', () => {
  assert.deepEqual([...WRITE_APPROVAL_MODES], ['off', 'dangerous', 'all']);
  assert.equal(normalizeWriteApproval(undefined), 'off');
  assert.equal(normalizeWriteApproval('always'), 'off');
  assert.equal(normalizeWriteApproval('dangerous'), 'dangerous');
  assert.equal(normalizeWriteApproval('all'), 'all');
  assert.equal(createWritePolicy({ writeApproval: 'always' }).writeApproval, 'off');
});

test('read-only mode denies every write, with or without an agent, and allows reads', () => {
  const policy = createWritePolicy({ readOnly: true });
  const denied = policy.decide(call({ publicName: 'mcp__flowus__mcp__update_page' }));
  assert.equal(denied.kind, 'deny');
  assert.match(denied.reason, /read-only mode/u);
  assert.match(denied.reason, /mcp__flowus__mcp__update_page/u);
  assert.equal(denied.info.code, FLOWUS_READ_ONLY_CODE);
  assert.equal(policy.decide(call({ hasAgent: false })).kind, 'deny', 'standalone writes are denied too');
  assert.equal(policy.decide(call({ readOnly: true, rawName: 'get_page' })).kind, 'allow');
});

test('dangerous mode asks for overwrite and structural tools only', () => {
  const policy = createWritePolicy({ writeApproval: 'dangerous' });
  for (const rawName of ['update_page', 'update_block', 'mutate_database', 'update_database_view', 'edit_page_text', 'move_page', 'trash_page', 'trash_block', 'restore_page']) {
    const decision = policy.decide(call({ publicName: 'mcp__flowus__mcp__' + rawName, rawName }));
    assert.equal(decision.kind, 'ask', rawName);
    assert.equal(decision.info.code, FLOWUS_WRITE_APPROVAL_CODE);
    assert.ok(decision.reason.includes(rawName), 'the reason names the tool');
    assert.equal(typeof decision.displayReason.en, 'string');
    assert.equal(typeof decision.displayReason.zh, 'string');
  }
  for (const rawName of ['create_page', 'append_block_children', 'duplicate_page', 'get_page', 'search_text']) {
    const decision = policy.decide(call({ publicName: 'mcp__flowus__mcp__' + rawName, rawName, readOnly: rawName === 'get_page' || rawName === 'search_text' }));
    assert.equal(decision.kind, 'allow', rawName);
  }
});

test('dangerous patterns match the public name and accept custom patterns', () => {
  const policy = createWritePolicy({ writeApproval: 'dangerous' });
  // Even without the raw name, the public name carries the same suffix.
  assert.equal(policy.decide(call({ publicName: 'mcp__flowus__flowus_trash_block', rawName: '' })).kind, 'ask');
  assert.equal(policy.matchesDangerous({ publicName: 'mcp__flowus__x', rawName: 'update_database_view' }), true);
  assert.equal(policy.matchesDangerous({ publicName: 'mcp__flowus__x', rawName: 'create_page' }), false);

  const custom = createWritePolicy({ writeApproval: 'dangerous', dangerousTools: ['*append*', 'mcp__flowus__exact'] });
  assert.equal(custom.decide(call({ rawName: 'append_block_children' })).kind, 'ask');
  assert.equal(custom.decide(call({ rawName: 'update_page' })).kind, 'allow');
  assert.equal(custom.decide(call({ rawName: 'anything', publicName: 'mcp__flowus__exact' })).kind, 'ask');
});

test('all mode asks for every non-read-only tool', () => {
  const policy = createWritePolicy({ writeApproval: 'all' });
  assert.equal(policy.decide(call({ rawName: 'create_page' })).kind, 'ask');
  assert.equal(policy.decide(call({ rawName: 'append_block_children' })).kind, 'ask');
  assert.equal(policy.decide(call({ rawName: 'get_page', readOnly: true, publicName: 'mcp__flowus__mcp__get_page' })).kind, 'allow');
});

test('reads and standalone calls are never asked', () => {
  const policy = createWritePolicy({ writeApproval: 'all' });
  assert.equal(policy.decide(call({ readOnly: true, rawName: 'search_text' })).kind, 'allow');
  assert.equal(policy.decide(call({ hasAgent: false, rawName: 'update_page' })).kind, 'allow');
});

test('custom dangerous patterns are filtered to usable strings', () => {
  const policy = createWritePolicy({ writeApproval: 'dangerous', dangerousTools: ['', '  ', 42, '*move*'] });
  assert.deepEqual(policy.dangerousTools, ['*move*']);
  assert.equal(policy.decide(call({ rawName: 'move_page' })).kind, 'ask');
  assert.equal(policy.decide(call({ rawName: 'update_page' })).kind, 'allow');
});
