/**
 * The package version has one source: `package.json`.
 *
 * It used to be restated in the plugin entry and in the MCP client identity, so
 * a release could report one number in `/flowus status`, another to the FlowUs
 * server, and a third on npm. These assertions fail the build as soon as a
 * release forgets one of the three.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import * as plugin from '../lib/index.js';
import { CLIENT_INFO } from '../lib/mcp-session.js';
import { PACKAGE_NAME, VERSION } from '../lib/version.js';

const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('the version is read from the installed manifest', () => {
  assert.equal(VERSION, manifest.version);
  assert.match(VERSION, /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u);
});

test('the package name is read from the installed manifest', () => {
  assert.equal(PACKAGE_NAME, manifest.name);
});

test('every consumer reports that version', () => {
  assert.equal(plugin.VERSION, VERSION);
  assert.equal(CLIENT_INFO.version, VERSION);
});

test('the advertised release matrix matches the engines contract', () => {
  // `engines.dsh` is what an installer enforces; `dsh.compatibility` is what the
  // plugin market advertises. A release that widens one and forgets the other
  // claims support it does not allow — exactly the drift this file exists for.
  const normalize = (value) => String(value).split('||').map((entry) => entry.trim()).join('||');
  assert.equal(normalize(manifest.dsh.compatibility.dsh), normalize(manifest.engines.dsh));
  assert.deepEqual(
    Object.keys(manifest.dsh.compatibility.dshReleases),
    String(manifest.engines.dsh).split('||').map((entry) => entry.trim()),
  );
  for (const status of Object.values(manifest.dsh.compatibility.dshReleases)) {
    assert.equal(status, 'compatible');
  }
});
