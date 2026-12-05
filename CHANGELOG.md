# Changelog

All notable changes to this plugin are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## 0.2.0

### Added

- **`disabledTools` keeps a tool out of the model's schema block.** Patterns
  match the model-facing name or the server's raw name and accept `*`, so
  `flowus_delete*` hides a family without collapsing the rest of the catalogue
  into a truncated `maxTools` slice. Filtering happens before the `maxTools`
  cut, and every hidden tool is named in the log so a surprising absence is
  explainable.
- **The shipped `SKILL.md` is registered with the host.** The operating manual
  for the `flowus_*` tools used to be repository documentation that the
  installed package did not contain: an agent followed it only if a human copied
  it into `<DSH_HOME>/skills`. When the host exposes `ctx.skills.register()`,
  the plugin now registers the same document as a runtime skill
  (`source: bundled`), and `publishSkill: false` turns that off. A project
  skill with the same name still outranks it. Registration is best-effort: a
  missing service, an older registry or a rejected duplicate only logs.
- **A settings-page fact for the loopback callback URI and for the shipped
  skill.** Both are troubleshooting surfaces: the first says which port this
  installation actually registers with, the second says whether the model can
  see the manual.

### Changed

- **The version has one source again.** It was restated in three places —
  `package.json`, the plugin's `VERSION` export and the MCP `CLIENT_INFO` — so a
  release could report one number in `/flowus status`, another to the FlowUs
  server and a third on npm. `lib/version.js` reads the manifest and
  `tests/version.test.js` holds every consumer to it, including the release
  matrix in `dsh.compatibility` against `engines.dsh`.
- **Both large files are typechecked.** `lib/index.js` is in the main program
  now that `lib/services.d.ts` pulls in the host service augmentations, and the
  missing `z.infer` helper is replaced by the validated-config description.
  `lib/client.js` gets its own program (`tsconfig.client.json`) against the
  shims in `types/browser-shims`, because the shell supplies `react` and the
  primitives from a frozen module table that this repository never installs.
- **A busy callback port is reported, not hidden.** Falling back to an ephemeral
  port changes the redirect URI, which changes the client registration, which
  hits a rate-limited endpoint. `/flowus login`, the log and the settings page
  now say the port fell back and that a fresh registration was needed.

### Fixed

- **The integration suite runs again on the current runtime.** From
  `0.2.2` on, `tools.execute()` and `systemPrompt.assemble()` resolve a tool
  executor and refuse to run without one, and `execute()` takes a batch instead
  of a single call. The suite now loads
  `@deepseek-ai/dsh-tool-executor-native` when the host ships it and drives
  whichever dispatch contract the release exposes, so it is green on both sides
  of the change instead of failing on the new one.

### Compatibility

- Added: DSH `0.2.2-rc.5` (`cordis ~4.1.0`, `schemastery ~3.19.0`), verified
  end to end on that runtime: both typecheck programs pass, 206 offline tests
  with 203 passing and 3 live tests skipped.
- Unchanged: DSH `0.2.0-rc.2`, `0.2.1-alpha.1`, `0.2.1-alpha.2`; the CI matrix
  still runs all four.
- `0.2.1-alpha.3`／`alpha.4` remain unclaimed: the host half was verified on
  alpha.3, the client half was not.
- The client half on `0.2.2-rc.5` is supported on the evidence that the shell's
  frozen module table still exports
  `@deepseek-ai/dsh-client-ui-primitives`, even though the package is no longer
  installed as a runtime dependency. No real settings-page load was performed on
  that release yet.

## 0.1.1

### Security

- **Raised the MCP client floor to `^2.2.0`** (`@modelcontextprotocol/client`,
  previously pinned to `2.0.0`). [GHSA-6qxp-vccf-f47h](https://github.com/advisories/GHSA-6qxp-vccf-f47h)
  / CVE-2026-104850 (high, CVSS 7.5) covers `>=2.0.0 <2.2.0`: the OAuth client
  did not tie saved credentials to the authorization server they belong to, so a
  malicious or compromised MCP server could name its own authorization server
  and receive the stored `refresh_token` and `client_secret` with no user
  interaction. The client now records the authorization server as `issuer` on
  saved credentials and refuses to present them elsewhere (SEP-2352). No source
  change was needed for the upgrade: the offline suite and the live smoke tests
  pass unchanged against `2.3.1`.
- **The provider refuses cross-issuer credentials itself.** `tokens()` and
  `clientInformation()` now return nothing when the requested authorization
  server disagrees with the `issuer` recorded on the stored credential, so the
  binding holds even for a caller that drives the provider with an SDK version
  predating the fix. The user is asked to sign in again instead of leaking a
  refresh token to a different authorization server.
- **A loopback callback request can no longer cancel a login.** The listener now
  validates the login attempt's `state` *before* it looks at `error` (constant
  time, exactly one value), accepts `GET` only, ignores a callback it cannot
  prove is its own instead of settling on it, and echoes server-supplied error
  text into the browser page escaped and truncated. Binding is restricted to a
  loopback host (RFC 8252 §7.3), and `callbackHost` is validated as such.
- **Stored credentials are bound to the resource they were issued for.** The
  resource URL recorded at authorization is compared with the configured
  `serverUrl` before any connection is opened; a mismatch refuses and asks for
  re-authorization rather than presenting the FlowUs bearer token to whatever
  endpoint the configuration now names. `sameResourceUrl` tolerates a path
  ancestor and a trailing slash, and never confuses a look-alike host or a
  sibling path.
- **The server does not get to size the system prompt.** Its instructions are
  bounded by `maxInstructionChars` (default 32,000, the same ceiling the stock
  MCP bridge applies at 32 KiB), truncating with a stated omission and a warning
  instead of letting a hostile or broken server exhaust the context window; the
  section that carries them now labels them as server-provided data.
- **The state file uses the harness's own write primitives when present.**
  `@deepseek-ai/dsh-atomic-write` (an optional peer) supplies a random-suffix
  sibling opened with exclusive create, a rename commit and a cross-process
  writer lock, so two DSH processes sharing one `DSH_HOME` can no longer
  resurrect a state the other just replaced — a rotated refresh token lost that
  way signs the user out. A host without the primitives keeps an equivalent local
  implementation, and logout prunes the temporary and quarantined siblings a
  failure may have left behind.

### Added

- **A bound on what one result forwards.** `maxResultChars` (default 32,000)
  keeps the head and the tail of an oversized result and states exactly how much
  was dropped, so a reader can tell truncation from a short answer and ask for a
  narrower query; the structured-content projection is bounded the same way, and
  an oversized inline payload (a base64 image or blob) is replaced by its size in
  the stored raw blocks. `0` disables the bound.
- **Readable call cards.** Every published tool now supplies `presentCall`: the
  card kind separates searches and reads from the calls that change the
  workspace, and the title names the subject of the call instead of dumping its
  arguments.
- **`deferToolLoading` (off by default).** Publishes the tools with the
  harness's deferred-loading flag, which the DeepSeek route forwards as
  `defer_loading`; a route without tool-update support strips the flag and sends
  the full list, so enabling it can never be worse than the current behaviour.
  The measured catalogue payload it covers: 41 tools, 20,393 characters, about
  8,424 estimated tokens per request.
- **A development baseline that runs in CI.** `npm run typecheck` checks the
  shipped JSDoc through `tsc` (`jsconfig.json` plus `typescript` and
  `@types/node` as devDependencies), `npm run check` is now what
  `prepublishOnly` runs, a committed `package-lock.json` makes `npm audit`
  possible at all — the missing lockfile is why the vulnerable
  `@modelcontextprotocol/client` pin went unnoticed — and
  `.github/workflows/ci.yml` runs the typecheck and the suite against every
  declared DSH release.
- **`scripts/link-runtime-packages.mjs` links each `@deepseek-ai/*` package
  individually**, replacing the whole-scope junction the README used to
  prescribe. Measured difference under an accidental `npm install`: the
  individual links are deleted while the packages they point at survive, whereas
  the whole-scope junction lets npm walk through it and delete the packages
  inside the runtime.
- **Offline coverage of the authorization exchange.** `lib/login.js` gains a
  documented `authImpl` seam (defaulting to the SDK's `auth`) and
  `tests/login.test.js` covers both legs, cancellation, timeout, the
  already-authorized short circuit and stale-redirect invalidation without a
  network. `lib/login.js` goes from 36.5% to 96.5% of lines and
  `lib/mcp-session.js` from 43.9% to 93.7%; the suite as a whole reaches 94.1%
  over 164 tests.

### Fixed

- **A lost MCP session heals itself.** The FlowUs server forgets a session it no
  longer holds and answers `-32001 Session not found`; the plugin now
  reconnects once, re-registers the tool list and replays the call (or the
  discovery request) in flight, instead of failing every tool until a human ran
  `/flowus reload`. Verified against the live server by poisoning a real session
  id: the call was replayed after a reconnect and returned real data.
- **`tools/list_changed` now re-registers the published generation.** The
  notification previously updated a cached list nothing read, while the README
  claimed a re-sync; the session now hands the refreshed list to the plugin,
  which replaces the generation through the same path as `/flowus reload`.
- **The read-only tool label renders as a filled capsule.** It used the
  primitives' `quiet` tone, which sets no background, so next to the write tag it
  read as bare text; the neutral capsule is used instead, and the render test now
  asserts the tone rather than only the label text.

### Changed

- **Settings page.** The authorized-but-disconnected state explains the missing
  session instead of reusing the credential copy; the tool catalogue is
  searchable by name or description and labels each tool read-only or write; the
  credential path and the authorization URL have copy buttons; the last sync and
  a pending login show a relative time; the server version is displayed; a
  hidden tab stops polling and regaining focus refreshes immediately; the
  pending banner and the error line are announced through `aria-live`/`alert`.
  The host snapshot's tool entries now carry `readOnly`.

### Fixed

- **Transient gateway failures are retried instead of recorded forever.** The
  endpoint answers short 503 windows from the nginx in front of it (measured:
  every MCP endpoint 503, healthy again eight seconds later). A gateway rejection
  is now replayed with bounded exponential backoff and jitter (three retries,
  500 ms base, 8 s cap), an ambiguous failure (500/429/reset) is replayed only
  for a read-only tool so a write is never applied twice, and a transient sync
  failure now re-syncs on its own after 5 s, 15 s and 60 s the way the harness's
  own MCP bridge reconnects. Verified live by having the first two attempts
  return the real 503 page: the third reached the server and returned real data.
- **Failures are described in one short, markup-free sentence.** The SDK puts the
  whole response body in the error message, so a gateway page used to reach the
  status snapshot, the settings page, `/flowus status` and the model as hundreds
  of characters of HTML. Everything the plugin surfaces now goes through a
  description that names a known status, strips markup, collapses whitespace and
  caps the length; the snapshot also carries `lastErrorKind`, so the settings
  page and `/flowus status` say the failure is temporary and being retried.

### Compatibility

- Unchanged: DSH `0.2.0-rc.2`, `0.2.1-alpha.1`, `0.2.1-alpha.2`; the same peer
  ranges as `0.1.0`, plus the new optional `@deepseek-ai/dsh-atomic-write` peer.
- **`0.2.1-alpha.3` is verified for the host half but not claimed.** On a
  complete alpha.3 runtime (609 packages, peer closure resolved) all 180 offline
  tests pass exactly as on `0.2.0-rc.2`, and the alpha.3 pairings
  (`cordis@4.0.5-alpha.2`, `schemastery@3.18.5-alpha.2`,
  `dsh-tools@0.2.1-alpha.3`) already fall inside the declared ranges. The client
  half is unverified: the alpha line no longer ships
  `@deepseek-ai/dsh-client-ui-primitives` as a runtime dependency package, while
  the settings-page bundle `require`s that module id from the shell's table
  (the id still appears in the alpha.3 shell bundle, so the outcome is open).
  Claiming the release needs one real settings-page load on alpha.3.

## 0.1.0

First public release.

### Added

- **Browser OAuth against the official FlowUs MCP server**
  (`https://mcp.flowus.cn/message`): RFC 9728 resource discovery, RFC 8414
  authorization-server metadata, RFC 7591 dynamic client registration and PKCE
  S256, with a one-shot loopback callback (`127.0.0.1:42813/callback`) and a
  `state` check on the redirect. No static token is ever requested or stored.
- **FlowUs tools as native agent tools**, named `mcp__flowus__<rawName>` exactly
  like the stock MCP bridge, with the server's JSON Schema lowered onto the
  harness parameter DSL and the canonical output contract enforced.
- **`/flowus` command**: `status`, `login`, `logout`, `tools`,
  `call <tool> [json]`, `reload`, `help`.
- **Settings → FlowUs page**: load/authorization/connection state, the
  credential-file path, scope, expiry and refresh-token facts, the published
  tools, and buttons for sign-in, cancel, reconnect, sign-out and refresh. The
  page is a build-free `window.__ModuleLoader__` bundle; it reads the host
  through `/flowus/api/*`, guarded by the composition's connection trust fence.
- **System-prompt section** carrying the server's instructions and the tool
  catalog, plus an explicit "not connected yet, run /flowus login" hint.
- **Private OAuth state file** at `<DSH_HOME>/flowus/oauth.json` with atomic,
  serialized writes; logout drops tokens while keeping the dynamic
  registration, which the rate-limited registration endpoint rewards.

### Fixed during pre-release verification against a live workspace

- **Tool calls are serialized per MCP session.** FlowUs answers a second
  in-flight call on one session with JSON-RPC `-32002` ("MCP session has too
  many concurrent tool calls"), so a parallel batch of read-only calls lost
  one. Calls now queue on one lane and a concurrency rejection additionally
  retries with bounded backoff (verified: 5 concurrent calls, 5/5 ok).

### Compatibility

- Supported DSH releases: `0.2.0-rc.2`, `0.2.1-alpha.1`, `0.2.1-alpha.2`.
- Peer ranges match those runtimes: `@deepseek-ai/dsh-*` share one exact-version
  disjunction, while `@deepseek-ai/cordis` and `@deepseek-ai/schemastery` carry
  `~4.0.4 || ~4.0.5-alpha.1` and `~3.18.4 || ~3.18.5-alpha.1`.
