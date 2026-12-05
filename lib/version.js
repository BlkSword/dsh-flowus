/**
 * The plugin's own identity, read from the package manifest.
 *
 * The version used to be restated in three places — `package.json`, the
 * plugin's `VERSION` export, and the MCP `CLIENT_INFO` — so a release could
 * ship a status snapshot that disagreed with the installed package. The
 * manifest is the only source now; `tests/version.test.js` holds every
 * consumer to it.
 *
 * @module dsh-flowus/version
 */

import { readFileSync } from 'node:fs';

/** Locator for the manifest of the installed package. */
const MANIFEST_URL = new URL('../package.json', import.meta.url);

/** Fallback package name, used only when the manifest omits one. */
const FALLBACK_PACKAGE_NAME = '@blksword/dsh-flowus';

/** @type {{ name?: unknown, version?: unknown }} */
let manifest = {};
try {
  manifest = JSON.parse(readFileSync(MANIFEST_URL, 'utf8'));
} catch (error) {
  const detail = error instanceof Error ? error.message : String(error);
  throw new Error(`dsh-flowus: cannot read the installed package manifest at ${MANIFEST_URL.href}: ${detail}`);
}

/** The package name as installed, e.g. `@blksword/dsh-flowus`. */
export const PACKAGE_NAME =
  typeof manifest.name === 'string' && manifest.name.length > 0 ? manifest.name : FALLBACK_PACKAGE_NAME;

/** The installed package version, e.g. `0.2.0`. */
export const VERSION = typeof manifest.version === 'string' && manifest.version.length > 0 ? manifest.version : '0.0.0';
