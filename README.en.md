# @blksword/dsh-flowus

English | [中文](./README.md)

A FlowUs integration plugin for DeepSeek Harness (DSH). The plugin performs OAuth 2.1 authorization against the official FlowUs MCP server (`https://mcp.flowus.cn/message`) entirely within the host process — RFC 9728 metadata discovery, RFC 7591 dynamic client registration and PKCE S256 — registers the tools published by that server as native agent tools, and provides a `/flowus` command, write guardrails, an attachment upload channel and a settings-panel page. The authorization flow does not use a static token.

## Scope

- **Browser authorization.** An OAuth 2.1 authorization-code flow against the official FlowUs MCP server, with a loopback callback listener on `127.0.0.1`. Access and refresh tokens are stored in a plugin-private state file and renewed automatically.
- **Native tools.** Every tool published by the FlowUs MCP server is registered with the DSH tool registry under the same naming convention as the stock MCP bridge, namely `mcp__flowus__<tool>`.
- **`/flowus` command.** Status reporting, authorization, sign-out, tool listing, direct invocation, attachment upload, reconnection and help.
- **Write guardrails.** `readOnly` keeps write tools off the model's schema and refuses direct writes; `writeApproval` uses the host's `tools/pre-execute` and approval service to ask the user before overwrite-style updates, moves, trash/restore and the other dangerous writes (or every write), closing the gap left by prompt-only rules.
- **Attachment upload channel.** Attach files in the composer and run `/flowus upload <page_id>`; the whole transaction (request upload URL → upload bytes → append the file block) runs in the host, so the upload URL and headers never reach the model, the command output or the logs.
- **Settings page.** A dedicated FlowUs page in the settings panel: authorization and connection state, the effective write policy, the bundled skills, the server version, the tool catalogue (searchable by name or description, each entry labelled read-only or write), and the authorization, reconnection, sign-out and refresh actions. The credential path and the authorization URL can be copied with one click, the page polls while a browser login is pending, and it refreshes immediately when the tab regains focus.
- **Quiet in-conversation tool rows.** Since 0.5.0 each FlowUs tool call follows the host ToolRow rhythm: a leading document glyph, a stable `FlowUs · action` title, a muted summary and a state label. Page results show a rounded “Open in FlowUs” pill; search/list results show up to five rounded title pills; workspace-directory results show the entry count. Raw output, JSON, ids and bare URLs are no longer rendered in the conversation; the model still receives the full result.
- **Per-conversation FlowUs page scope.** A rounded `FlowUs pages` chip at the left of the composer tool row opens a searchable page checklist and lets the user choose which FlowUs pages the agent may see in this conversation; the default is `none selected` (no page is visible), and the user can tick pages or use **Select all**. The host enforces the selection at the tool boundary: direct calls must target a selected page, search/list/directory results are filtered to the selection, and calls whose target cannot be determined are denied. The selection is stored per session in `<DSH_HOME>/flowus/scopes.json` and does not affect other conversations. The host also writes the current session's selected pages (or `none selected`) into the system prompt, so the model knows the current scope.
- **System-prompt section.** The server instructions, the current tool catalogue and the effective write policy are contributed to the system prompt, with explicit guidance when the workspace is not yet authorized.
- **The shipped FlowUs skills.** The root `SKILL.md` (the operating manual) and three workflows under `skills/` (weekly report, meeting notes, trash and restore) ship inside the package; when the host exposes `ctx.skills`, the plugin registers them as runtime skills (`source: bundled`), so installing the plugin is enough for the model to see the rules and for users to invoke the workflows from the skill catalogue in 0.3.0. A project skill with the same name outranks any of them.

## Background

The DSH package `@deepseek-ai/dsh-mcp-client` supports `stdio` and `streamable-http` with static request headers, but not MCP OAuth. The official FlowUs MCP server uses OAuth 2.1 and requires a client that cannot complete the authorization flow to report that condition rather than fall back to a static token. This plugin implements the OAuth client flow and bridges the discovered tools onto `ctx.tools`.

## Requirements

| Item | Requirement |
| --- | --- |
| DSH | `0.2.0-rc.2`, `0.2.1-alpha.1`, `0.2.1-alpha.2`, `0.2.2-rc.5`, `0.3.0-rc.2`, `0.3.0-rc.3` or `0.3.0-rc.4` (see Compatibility) |
| Node.js | The plugin itself needs `>= 22`; DSH 0.2.2 requires `>= 24.9.0` and DSH 0.3.0 requires `^24.22.3 \|\| >=26.13.1` |

## Installation

### From npm

> The npm version can lag the git tags, because a release needs a human 2FA approval. If the version you want is not on npm yet, use the GitHub installation path below or the tarball attached to the release.

```powershell
dsh plugin --profile web add @blksword/dsh-flowus@latest
```

`dsh plugin add` performs the following steps:

1. installs the package through pnpm;
2. reads the `dsh.bundle.patch` declaration in the package and appends `@blksword/dsh-flowus` to `dsh.profile.bundles`, so no manual edit of `package.json` is required;
3. resolves the `@deepseek-ai/*` implementations provided by the DSH installation through peer dependencies.

pnpm 11 applies `minimumReleaseAge`, which defaults to 1440 minutes: a version published less than 24 hours ago is skipped when `@latest` is resolved, the resolution falls back to the previous version, and the exit code still reports success. To install a recent release, name the exact version:

```powershell
dsh plugin --profile web add @blksword/dsh-flowus@0.5.1
```

### From GitHub

The repository is public, so the same package can be installed without a registry:

```powershell
dsh plugin --profile web add github:BlkSword/dsh-flowus
```

This path has been verified end to end: pnpm resolves the git dependency, the bundle entry is written to `dsh.profile.bundles`, and the loader composes and imports the plugin row (`dsh --profile <name> --dump-config` and `--dump-config-schema` both succeed). For a reproducible installation, pin a commit with `github:BlkSword/dsh-flowus#<commit-sha>`; subsequent updates are retrieved with `dsh plugin --profile web update @blksword/dsh-flowus`.

### From a local checkout

```powershell
# 1. Pack into the profile directory
npm pack --pack-destination "$env:USERPROFILE\.dsh\profiles\web"

# 2. Install from the profile directory (relative specifier)
dsh plugin --profile web add "file:./blksword-dsh-flowus-0.5.1.tgz"
```

> Windows note: pnpm interprets absolute `link:D:/...` and `file:D:/...` specifiers as relative paths and creates an invalid link pointing at `...\profiles\web\D:\...`. Pack the tarball into the profile directory first, then use the relative `file:` specifier shown above.

### After installation

Restart `dsh web` and reload the browser page. The client entry graph (`window.__DSH_BOOT__`) is composed at process start, and with the default `dsh-hmr` configuration (`root: []`) only explicit configuration watches remain active, so a newly added plugin is not hot-loaded into a running process. Confirm the result with `/flowus status` or through Settings → FlowUs.

## Compatibility

This release (0.5.1) supports DSH `0.2.0-rc.2`, `0.2.1-alpha.1`, `0.2.1-alpha.2`, `0.2.2-rc.5`, `0.3.0-rc.2`, `0.3.0-rc.3` and `0.3.0-rc.4`, and no other versions. The peer dependencies and the compatibility record name exactly those seven releases.

| DSH release | `@deepseek-ai/cordis` | `@deepseek-ai/schemastery` |
| --- | --- | --- |
| `0.2.0-rc.2` | `~4.0.4` | `~3.18.4` |
| `0.2.1-alpha.1` | `~4.0.5-alpha.1` | `~3.18.5-alpha.1` |
| `0.2.1-alpha.2` | `~4.0.5-alpha.1` | `~3.18.5-alpha.1` |
| `0.2.2-rc.5` | `~4.1.0` | `~3.19.0` |
| `0.3.0-rc.2` | `~4.2.0` | `~3.20.0` |
| `0.3.0-rc.3` | `~4.2.0` | `~3.20.0` |
| `0.3.0-rc.4` | `~4.2.0` | `~3.20.0` |

The `@deepseek-ai/dsh-*` peer dependencies use one exact-version disjunction, `0.2.0-rc.2 || 0.2.1-alpha.1 || 0.2.1-alpha.2 || 0.2.2-rc.5 || 0.3.0-rc.2 || 0.3.0-rc.3 || 0.3.0-rc.4` (`dsh-mcp-resources` is an optional peer new in 0.4.0), while `@deepseek-ai/cordis` and `@deepseek-ai/schemastery` use the paired ranges `~4.0.4 || ~4.0.5-alpha.1 || ~4.1.0 || ~4.2.0` and `~3.18.4 || ~3.18.5-alpha.1 || ~3.19.0 || ~3.20.0`. Every `@deepseek-ai/*` package is provided by the active dsh profile and must not be added as a separate dependency.

The prerelease range clauses are required rather than cosmetic: a prerelease version satisfies a range only when a comparator carries a prerelease identifier on the same `major.minor.patch`, so `~4.0.4` does not accept `4.0.5-alpha.1`, and `0.2.0-rc.2` does not accept `0.2.1-alpha.1`.

**What 0.4.0 adds.** MCP resources through the host's shared `list_mcp_resources` / `read_mcp_resource` tools (on by default; `publishResources: false` opts out), MCP prompts through the human-invoked `/flowus prompt [name] [jsonArgs]`, and FlowUs tool-call cards in the Web client (`tool.call.toolview` entries for every `mcp__flowus__*` tool, with result meta produced by `buildPresentationMeta`). Compatibility widens from 0.3.0-rc.2 to 0.3.0-rc.3 and 0.3.0-rc.4, both of which are also in the CI matrix (Node 24.22.3). Resource and prompt paths are covered by offline tests only; no live FlowUs workspace was exercised for this release.

**Adapting to the 0.3.0 line (retained).** On `0.3.0-rc.2` (with `cordis@4.2.0`, `schemastery@3.20.0`, `dsh-tools@0.3.0-rc.2`) both typecheck programs pass and the offline suite reports 254 tests, 251 passed, 0 failed and 3 live tests skipped; typecheck and the offline suite pass on all five declared releases; on a real DSH 0.3.0-rc.2, a packed tarball installed without an exemption, `dsh web` booted, and the settings page (Chinese and English) plus the Plugins page were exercised in headless Chrome with zero console errors. That line brought the following host changes, all handled here:

- **Route trust fence.** 0.3.0 removed `ctx.connection.requestRejection()`; WebServer routes now declare `auth: 'required'`, admission (Host/Origin plus login authentication) runs before the handler, and the admitted `peer` arrives as the handler's third argument. On 0.3.0 the plugin registers its routes with `auth: 'required'` and requires `peer.principal.kind === 'owner'` in the handler (only the local owner may start a login, sign out or read status); on 0.2.x it keeps calling the legacy `requestRejection`. An unauthenticated request receives 401 and a cross-origin request 403, both measured on the live runtime.
- **Tool pipeline.** The native executor was renamed to `@deepseek-ai/dsh-tool-registry-native` (`setRoot` replaces `setExecutor`); `ctx.tools.schemas()` was removed and `ctx.tools.getAll()` returns the definitions directly; `ctx.tools.get()` throws `TOOL_REGISTRY_UNAVAILABLE` while no root is selected (0.2.x threw `TOOL_EXECUTOR_UNAVAILABLE`), so the squatter check tolerates that error instead of aborting tool synchronization. The integration suite chooses the executor/root registry by the installed `dsh-tools` version and drives both dispatch contracts.
- **Prompt assembly.** In 0.3.0 `SystemPrompt` injects `sessionProjections` and `ToolsService` injects `systemPrompt`; the plugin only consumes the section registry, and the integration suite supplies a minimal stand-in for the former so the real service chain activates.
- **Remote execution hosts.** 0.3.0's `ToolDefinition.host` declares how a tool relates to the machine a call targets. FlowUs tools are cloud calls, so they declare `host: 'independent'` and are no longer refused as unsupported on SSH/remote-host profiles (older releases ignore the field).
- **Compatibility gate.** 0.3.0 installation reads `engines.dsh` alone (not `dsh.compatibility`); both, the peer ranges and the CI matrix are kept in sync. The Node requirement comes from DSH itself: 0.2.2 requires `>= 24.9.0` and 0.3.0 requires `^24.22.3 || >=26.13.1`; the local 24.14.0 runs everything in practice, but CI pins 24.22.3 for 0.3.0.
- **The client half needs no change.** `lib/client.js`'s `__ModuleLoader__` registration, `settings.section` slot, `Button/Tag/StateDot/Input` usage and dictionaries remain valid on 0.3.0 (React 19, dynamic `ui-primitives`); `dsh.client.inject` needs neither additions nor removals. In a real browser the page appears both in the settings sidebar and on the plugin's Plugins-page entry. The page still uses root-relative `/flowus/api`, so it does not apply under Desktop `file://` or a path-prefixed mount (true since 0.2.2; not a 0.3.0 regression).

**Adapting to the 0.2.2 line (retained).** This release also passes both typecheck programs and the offline suite on `0.2.2-rc.5`. The batch `execute({ calls })`, explicit executor plugin, `ctx.skills.register()` and service type augmentations from 0.2.2 remain supported; the 0.2.2 client half uses the same `lib/client.js` and was not separately exercised in a real browser.

**Still unclaimed.** `0.2.1-alpha.3` and `alpha.4` remain out: the host half was measured on alpha.3, the client half was not.

`@deepseek-ai/dsh-atomic-write` remains an optional peer: when present it supplies the atomic state-file write and the cross-process writer lock.

## First authorization

```
/flowus login
```

1. The plugin opens a one-shot callback listener on `127.0.0.1:42813/callback`.
2. The default browser is opened on the FlowUs authorization page. If it cannot be opened automatically, the full authorization URL is printed by the command and shown on the settings page.
3. After the user approves the request, the browser is redirected to the callback address.
4. The plugin exchanges the authorization code together with the PKCE verifier for a token set, then connects to the MCP server, discovers the tools and registers them.
5. The command reports the number of registered tools.

Once authorization has completed, FlowUs tasks can be requested from the agent in plain language.

## Commands

| Command | Effect |
| --- | --- |
| `/flowus` or `/flowus status` | Authorization state, connection state, credential-file path and the registered tool list |
| `/flowus login` | Browser authorization followed by a tool synchronization |
| `/flowus logout` | Deletes the tokens while keeping the dynamic client registration, which avoids the registration rate limit |
| `/flowus tools` | Lists the FlowUs tools registered for the model |
| `/flowus call <tool> [json]` | Invokes one tool directly, for example `/flowus call search_pages {"query":"weekly report"}`; write tools are refused in read-only mode |
| `/flowus upload <page_id>` | Uploads the files/images attached in the composer to one page (the whole transaction runs in the host) |
| `/flowus prompt [name] [jsonArgs]` | Lists the server's prompts or shows one prompt's text (optional flat JSON string arguments); prompt text is read on demand and never injected into the model automatically |
| `/flowus reload` | Reconnects and re-synchronizes the tool list |
| `/flowus help` | Usage |

## Settings page

The plugin contributes a dedicated page to the settings panel through the `settings.section` slot (`id: flowus`). The page reports state and performs the authorization-related operations:

- **State indicator.** Not authorized, waiting for the browser, authorized but not connected, or connected (with the tool count), rendered with `StateDot` and `Tag`.
- **State details.** MCP endpoint, tool namespace, credential-file path, granted scope, token expiry, whether a refresh token is stored, last synchronization time and the most recent error. `/flowus status` also reports MCP resource and prompt capability and the number of discovered resources.
- **Write policy and skills.** The effective `readOnly` / `writeApproval` policy, plus the number and names of registered bundled skills.
- **Actions.** Sign in (when unauthorized), re-authorize (when authorized), cancel (while an authorization is in progress), reconnect, sign out and refresh.
- **Tool list.** The `mcp__flowus__*` tools currently registered for the model, with their short descriptions.

Page data is read from the host route `GET /flowus/api/status`; the buttons post to `/flowus/api/login`, `/flowus/api/login-cancel`, `/flowus/api/logout` and `/flowus/api/reload` respectively. Every response carries the same status snapshot (`{ ok, snapshot }`), so a single rendering path covers all operations.

These routes are protected like every other DSH web surface: on 0.3.0 the route declares `auth: 'required'`, the host applies its Host/Origin and login-authentication fence before the handler, and the handler additionally requires the admitted peer to be the local owner; on 0.2.x the plugin calls `ctx.connection.requestRejection`. An unauthenticated request receives 401 and can neither read state nor start an authorization.

Authorization uses a start-then-poll pattern: `POST /flowus/api/login` returns immediately while the browser flow runs in the background, bounded by `loginTimeoutMs`; the page refreshes its status every 1.5 seconds while waiting, so no HTTP request is held open for an extended period.

## In-conversation page scope

The rounded `FlowUs pages` chip at the left of the composer tool row limits which FlowUs pages the agent may see in one conversation:

1. Clicking the chip asks the host to read the current FlowUs workspace directory (`flowus_list_workspace_directory`) and opens a searchable page checklist.
2. Ticking a page saves it for the current session; the chip shows `FlowUs pages · N`. With no pages ticked the chip shows `FlowUs pages · none`, meaning no page is visible; the footer's **Select all** action selects every available page at once.
3. The scope is always enforced (including `none selected`): the host denies FlowUs calls whose target is outside the selected pages in `tools/pre-execute`, and filters search/list/workspace-directory results in `tools/post-execute`; with `none selected` page calls are denied and list results are empty, while global metadata reads remain available. Neither the model nor the presentation metadata sees pages outside the scope.
4. The selection is stored per session in `<DSH_HOME>/flowus/scopes.json` and does not affect other conversations. Clearing the scope returns to `none selected`.
5. The host writes the current session's selected page titles/ids (or `none selected`) into the system prompt, so the model knows the current scope; the prompt updates when the selection changes.

Current limits: the scope matches page/database/mind-map ids exactly; block-level tools accept only a selected page id as `block_id` (the page root block) and reject nested block ids — use `flowus_get_page_markdown` to read page content; calls whose target cannot be determined are denied. The scope controls visibility only; writes remain governed by `readOnly` / `writeApproval`.

## Write guardrails

About half of the FlowUs tools change data. `trash_*` / `restore_*` are soft deletes and can be reversed; `update_page`, `update_block`, `edit_page_text`, `mutate_database`, `update_database_view` (whole-field replacement, full `page_sort` replacement) and `move_page` are overwrite-style or structural edits, and FlowUs keeps no version history. Two configuration switches form the runtime guardrail (both are off by default and change nothing until enabled):

```yaml
- id: flowus
  config:
    readOnly: false
    writeApproval: dangerous   # off | dangerous | all
    dangerousTools:
      - "*update*"
      - "*mutate*"
      - "*edit*"
      - "*move*"
      - "*trash*"
      - "*restore*"
```

- **`readOnly: true`** — write tools (`readOnlyHint !== true`) are no longer published, `/flowus tools` stops listing them, `/flowus call` refuses write tools, and `/flowus upload` is refused. The settings page and `/flowus status` show "read-only".
- **`writeApproval: 'dangerous' | 'all'`** — model-originated writes are intercepted in `tools/pre-execute` with the host's `ask` decision, resolved by `ctx.approval` and the Web/Desktop approval UI. `dangerous` matches `dangerousTools` (public or raw name, `*` wildcard, case-insensitive — the same syntax as `disabledTools`; the default covers overwrite updates, moves and trash/restore), while `all` covers every non-read-only tool.
- **Approval semantics** — only model calls carrying an Agent are asked; `/flowus call` is a human-typed command and does not prompt. Without an approval channel, or with `approvalPolicy: never`, an `ask` deterministically denies (fail closed; `APPROVAL_UNAVAILABLE` / `APPROVAL_REJECTED`). Enable it only where an approval UI exists, or use `readOnly`.
- A denied or cancelled call is not retried automatically; the system prompt tells the model to report the blocked operation instead of retrying silently.
- Read tools (`readOnlyHint === true`) always pass; standalone service calls without an Agent are not asked (read-only mode still denies writes).

## Attachment upload

FlowUs's `flowus_create_file_upload` returns a one-shot upload transaction (`method`, `upload_url`, `headers`, `oss_name`, `size`) and requires the MCP client to upload the bytes and then call `flowus_append_hosted_file` with the `oss_name` / `size` from that same response. The plugin turns that transaction into one user command:

```
attach files/images in the composer → /flowus upload <page_id>
```

1. The command declares `input.attachments: true`, so the host hands the composer's `ImageBlock` / `FileBlock` attachments to the handler. Only the `upload` verb accepts attachments; any other verb carrying them returns an error without consuming the originals.
2. The plugin reads the bytes through `ctx.attachments` (`readImage` for images; `readFileStream` for files with a `fileHostPath` fallback), then runs, sequentially: `create_file_upload` → upload the bytes to `upload_url` with the returned `method`/`headers` and require 2xx → `append_hosted_file` with the same `oss_name`/`size`. A missing transaction field or a `size` that disagrees with the actual byte count stops the transaction before the append.
3. `upload_url` and `headers` live only in the host closure: they are never logged, never enter the model context, and never appear in command output or error text; errors replace URLs and header values with placeholders and truncate the rest.
4. Multiple attachments upload one after another: a failed block is not retried, later blocks continue, a partial success reports both the uploaded list and the failures, and an all-failed batch fails the command. Read-only mode refuses uploads.
5. Limits: `uploadMaxBytes` defaults to 20 MiB (checked before and during reads) and `uploadTimeoutMs` defaults to 120 s per attachment for the whole transaction; cancellation aborts the in-flight upload and the remaining attachments.

## Bundled skills

When the host exposes `ctx.skills`, the plugin registers the following documents as runtime skills (`source: bundled`, an opaque resource base), so installing the plugin is enough to use them. A project skill with the same name outranks any of them, and `publishSkill: false` disables all registrations.

| Skill | Purpose |
| --- | --- |
| `flowus` (root `SKILL.md`) | Operating manual: help first, one call at a time, every ID from a read, confirm writes, trash/restore semantics |
| `flowus-weekly-report` | Collect the week's progress from pages and databases into a structured report, optionally written back to FlowUs after confirmation |
| `flowus-meeting-notes` | Turn meeting notes or a transcript into a FlowUs page with summary, decisions and action items |
| `flowus-trash-restore` | Trash and restore pages/blocks safely: read the target first, make sure its parent is not in trash, tell soft deletes apart from irreversible overwrites |

In 0.3.0 skills are model-invocable by default and also appear in the user skill catalogue/menu (`userInvocable` defaults to true); 0.2.x hosts surface them through their own skill entries.

## Configuration

Configuration is supplied by a profile patch layer (`$DSH_HOME/profiles/web/cordis.patch.yml`):

```yaml
- id: flowus
  config:
    callbackPort: 42813
    toolCallTimeoutMs: 60000
```

| Field | Default | Meaning |
| --- | --- | --- |
| `serverUrl` | `https://mcp.flowus.cn/message` | FlowUs MCP resource URL |
| `serverName` | `flowus` | Tool namespace (`mcp__<serverName>__*`) |
| `scope` | `all` | Requested OAuth scope (FlowUs publishes `all`) |
| `autoConnect` | `true` | Connect and publish tools at startup when a usable token exists |
| `failOnStartupError` | `false` | Whether a failed initial connection or tool synchronization fails plugin activation |
| `statePath` | empty → `<DSH_HOME>/flowus/oauth.json` | Credential and registration state file |
| `clientName` | `DeepSeek Harness` | Client name shown on the authorization page |
| `callbackHost` | `127.0.0.1` | Callback listener host |
| `callbackPort` | `42813` | Callback port; a fixed port allows one client registration to be reused |
| `callbackPath` | `/callback` | Callback path |
| `loginTimeoutMs` | `300000` | Upper bound for waiting on the browser |
| `openBrowser` | `true` | Whether to open the default browser automatically |
| `toolCallTimeoutMs` | `60000` | Timeout for a single tool call |
| `maxTools` | `128` | Upper bound on published tools (`0` disables the bound) |
| `disabledTools` | `[]` | Tools kept away from the model; a pattern matches the public or the raw name and accepts `*` (for example `flowus_trash*`) |
| `readOnly` | `false` | Read-only mode: write tools are not published, `/flowus call` writes and `/flowus upload` are refused |
| `writeApproval` | `off` | Write confirmation: `off`, `dangerous` (only `dangerousTools` matches), or `all` (every non-read-only tool), resolved by the host approval UI |
| `dangerousTools` | `["*update*","*mutate*","*edit*","*move*","*trash*","*restore*"]` | Patterns for `writeApproval: dangerous`; match the public or raw name, `*` wildcard |
| `uploadMaxBytes` | `20971520` (20 MiB) | Largest attachment `/flowus upload` reads and uploads, in bytes |
| `uploadTimeoutMs` | `120000` | Deadline for one attachment's whole upload transaction (request URL → upload bytes → append file block) |
| `publishSkill` | `true` | Register the shipped `SKILL.md` and the `skills/` workflows with the host's skill registry |
| `publishResources` | `true` | Register the FlowUs server with the host's shared MCP resource provider (`list_mcp_resources` / `read_mcp_resource`); silently skipped when the host has no `ctx.mcpResources` |
| `maxResultChars` | `32000` | Character ceiling for one tool result forwarded to the model; over it the head and tail survive with a stated omission (`0` disables the bound) |
| `deferToolLoading` | `false` | Publish the FlowUs tools as deferred: on a route that supports it the schemas are declared with `defer_loading` instead of entering the always-on context; a route without support ignores the flag |
| `maxInstructionChars` | `32000` | Character ceiling for the server's own instructions before they enter the system prompt; the rest is truncated and reported in the log (`0` disables the bound) |
| `promptSection` | `true` | Whether to contribute the FlowUs guidance and server instructions to the system prompt |

## Credentials and security

- The state file is located at `%DSH_HOME%\flowus\oauth.json` (by default `C:\Users\<user>\.dsh\flowus\oauth.json`) and contains the dynamically registered `client_id`, the token set, the PKCE verifier and the discovery cache. Writes prefer the harness primitives (`@deepseek-ai/dsh-atomic-write`: random-suffix sibling, `wx` exclusive create and rename, with its file lock serializing a cross-process read-modify-write; the peer is declared optional, and the store falls back to an equivalent local implementation), and set permissions to `0600` where the platform supports it. Logout also prunes leftover `<file>.*.tmp` and `<file>.corrupt` siblings.
- The client is a public client: `token_endpoint_auth_method = "none"` together with PKCE S256, and no client secret exists. The refresh token is the only long-lived credential.
- `logout` removes the tokens and the verifier while retaining the dynamic client registration. The registration endpoint is rate-limited (an observed `X-RateLimit-Limit` of 3), so reusing the registration avoids throttling on subsequent sign-ins.
- Network endpoints in use: `mcp.flowus.cn` (resource metadata and the MCP data plane) and `api.flowus.cn` (authorization, token and registration).
- To revoke access, revoke the application authorization on the FlowUs side and then run `/flowus logout` locally.
- **Settings-route authentication.** On 0.3.0 routes register with `auth: 'required'`: the host performs the Host/Origin and login-authentication fence, and the handler additionally requires the admitted peer to be the local owner (`principal.kind === 'owner'`). On 0.2.x `ctx.connection.requestRejection` provides the same fence. Measured: 200 same-origin, 401 without a session, 403 cross-origin.
- **Upload transaction secrecy.** The `/flowus upload` `upload_url` and `headers` exist only inside the host closure; error text replaces URLs and header values with placeholders and truncates, logs record only file names, byte counts and results, and the model only sees file names, sizes and block IDs.
- **Write guardrails.** A `writeApproval` `ask` goes through DSH's own approval channel and lands in the session audit; without an approval channel or with `approvalPolicy: never` it fails closed. `readOnly` blocks at both the publication and execution layers.

## Implementation

```
/flowus login
  ├─ open a one-shot listener on 127.0.0.1:42813/callback (state generated first)
  ├─ auth(provider, { serverUrl, scope })          ← driven by the MCP SDK
  │    ├─ RFC 9728 discovery  /.well-known/oauth-protected-resource
  │    ├─ RFC 8414 discovery  /.well-known/oauth-authorization-server
  │    ├─ RFC 7591 dynamic client registration when nothing is stored
  │    │  (loopback redirect, native application type)
  │    └─ build the PKCE(S256) authorization URL → redirectToAuthorization → browser
  ├─ browser approval → redirect carries ?code&state (a state mismatch is rejected)
  ├─ auth(provider, { serverUrl, authorizationCode, iss })
  │    └─ exchange for the token set (access + refresh) and persist it
  └─ MCP initialize → tools/list → register each tool with DSH (mcp__flowus__*)
```

- **Token renewal.** On a runtime 401 the SDK refreshes the token with the stored refresh token and retries once; if the retry still fails, the plugin reports an explicit "re-authorization required" error. The plugin records the acquisition time and lifetime of the token set and refreshes before connecting when the access token is already stale, so the first request does not have to fail with 401.
- **Tool-list changes.** `notifications/tools/list_changed` triggers a re-synchronization: the plugin adopts the new list and re-registers the whole generation, keeping the previous one when a re-registration fails.
- **Session self-healing.** When the server has forgotten the session (JSON-RPC `-32001`, or a 404 from the session endpoint), the plugin reconnects once, re-registers the tool list and replays the call in flight, so no manual `/flowus reload` is required.
- **Transient-failure backoff.** The nginx in front of `mcp.flowus.cn` answers short 503 windows (measured: every MCP endpoint 503, healthy again eight seconds later). A gateway rejection is replayed with bounded exponential backoff and jitter (three retries, 500 ms base, 8 s cap); an ambiguous failure (500/429/reset) is replayed only for a read-only tool, so a write is never applied twice by the plugin's own retry. A transient sync failure re-syncs on its own after 5 s, 15 s and 60 s, matching the harness's own MCP bridge.
- **Failure descriptions are sanitized.** The SDK puts the whole response body in its error message, so everything the plugin surfaces — the status snapshot, the settings page, `/flowus status`, the tool error the model reads — is one short sentence: a known status is named, markup is stripped, whitespace collapsed and the text capped at 200 characters; the raw gateway page only reaches the log. The snapshot also carries `lastErrorKind`, so the page and `/flowus status` can say the failure is temporary and being retried.
- **Result bound and call rows.** One result is truncated to `maxResultChars` before it reaches the model: the head and tail survive with the dropped character count stated, structured content is bounded the same way, and an oversized inline payload (a base64 image or blob) is replaced by its size in the stored raw blocks. Each tool also supplies a `presentCall` card whose `kind` separates reads and searches from writes and whose title names the subject of the call; since 0.4.0 every tool definition carries `output.presentationMeta` (`buildPresentationMeta` reads only the result's `structuredContent` or a complete JSON text projection, never arguments or body text; titles are capped at 120, ids at 80 and URLs at 300, only http(s) links survive, and the serialized meta stays within 1,500 characters). Since 0.5.0 the client registers `tool.call.toolview` entries that render each `mcp__flowus__*` call as a quiet row matching the host ToolRow rhythm: a leading document glyph, a stable `FlowUs · action` title, a muted summary and a state label; page/database/block/mind-map results show one rounded “Open in FlowUs” pill, search/list results show up to five rounded title pills, and workspace-directory results show the entry count. Raw output, JSON, ids and bare URLs are no longer rendered; the model still receives the full result.
- **Serialized invocation.** The FlowUs server permits only one in-flight tool call per MCP session; a concurrent call is answered with JSON-RPC `-32002`. The plugin therefore executes calls through a single serial queue and additionally retries a concurrency rejection with bounded backoff, so parallel read-only scheduling by the model does not fail (measured: five concurrent calls, all successful).
- **Naming conflicts.** If an `mcp__flowus__*` name is already owned by another plugin, the entire synchronization is refused and no partial generation is published.
- **Callback validation.** The callback listener accepts `GET` only and requires exactly one `state` that matches its own (compared in constant time). A request that fails either check is answered and then ignored — it never settles the login — so no local process or page can cancel an authorization in progress. The listener is bound to loopback only (RFC 8252 §7.3), and server-supplied error text reaches the browser escaped and truncated.
- **Credential binding.** Stored credentials record the resource URL they were issued for. When the configured `serverUrl` points at another resource, the plugin refuses to present the token and asks for re-authorization instead of handing the FlowUs token to a third-party endpoint.
- **Tool visibility.** `disabledTools` and `readOnly` filter one whole generation before it is published; both the public and the raw name take part in matching, `*` is a wildcard, and the filter runs before the `maxTools` cut. Every hidden tool is named in the log, so a read-only workspace no longer needs `maxTools` to cut the catalogue off.
- **Write guardrails.** `readOnly` hides write tools at publication and returns `deny` from `tools/pre-execute` for any write that still reaches the pipeline; `writeApproval` returns `ask` for model-originated matches and lets the host approval service resolve it. Both default to off; the settings page and `/flowus status` show the effective policy.
- **Per-conversation page scope.** The `FlowUs pages` control in the composer's `conversation.input.left` slot reads and writes the current session's selection through `/flowus/api/scope*`, persisted in `<DSH_HOME>/flowus/scopes.json`. With a scope active, `tools/pre-execute` requires every FlowUs call target id to belong to the selected pages (including nested `parent_id` fields in a body) and denies calls whose target cannot be determined; `tools/post-execute` filters search, list and workspace-directory results to the selection and rebuilds `text`/`blocks`/`structuredContent`, so neither the model nor the presentation metadata sees pages outside the scope. Global metadata reads (help/get_space/user lookups) stay available; with no pages selected the scope means `none selected`: page calls are denied and list results are empty. The per-session system prompt lists the selected pages or `none selected`, so the model knows the current scope.
- **Attachment upload.** `/flowus upload <page_id>` runs the whole `create_file_upload` → byte upload → `append_hosted_file` transaction inside the host; the upload URL and headers never leave the host closure, errors are redacted, and a transaction `size` that disagrees with the bytes stops the append. Attachments are read through `ctx.attachments`; no arbitrary local path is read.
- **The shipped skills.** When the host exposes `ctx.skills`, the plugin registers the root `SKILL.md` and the three workflows under `skills/` as runtime skills (`source: bundled`, an opaque resource base). A single failed registration, a missing service or a rejected duplicate only logs; none of them can stop the remaining skills or the FlowUs tools from loading.
- **Settings page and authentication.** The host half registers `/flowus/api/*` through `ctx.webServer.register`; on 0.3.0 the routes declare `auth: 'required'` and the handler requires the admitted peer to be the local owner, while 0.2.x keeps `connection.requestRejection`. The client half is a `window.__ModuleLoader__` classic script (`lib/client.js`, with no build step) registered into the `settings.section` slot. The two halves communicate through `fetch` and JSON snapshots; no custom RPC protocol is introduced.

## Development and testing

Local development installs from the lockfile and links one DSH runtime in (`node_modules` is not tracked):

```powershell
npm ci --ignore-scripts --legacy-peer-deps                    # install from the lockfile (includes typescript / @types/node)
npm install --no-save --no-package-lock --ignore-scripts --legacy-peer-deps @deepseek-ai/dsh@0.3.0-rc.2
npm run link-runtime                                          # link each package to that runtime

npm run check                                                 # both typecheck programs + offline suite: 325 tests, 322 passed, 3 live tests skipped
npm audit                                                     # dependency audit, which needs the lockfile
$env:DSH_FLOWUS_LIVE=1; node --test tests/flowus-live.test.js  # live smoke tests: 3
```

> **Link layout and order.** `scripts/link-runtime-packages.mjs` links every `@deepseek-ai/*` package individually (a junction on Windows) instead of linking the whole scope directory. The difference is measurable: `npm install` deletes the individual links but *keeps* the packages they point at, while a whole-scope junction lets npm walk through the link and delete the packages inside the runtime — which is how one DSH installation was destroyed. The order still holds: run every npm command first, link afterwards, and re-run `npm run link-runtime` after any npm/pnpm command that follows. When switching back and forth between 0.2.x and 0.3.x runtimes, the script also removes links left over by the previous runtime that the new one does not need (symlinks only; a real directory is never deleted), so stale packages cannot pollute resolution.

Test coverage:

| File | Coverage |
| --- | --- |
| `tests/tool-names.test.js` | Tool-naming contract (identical to the stock MCP bridge) |
| `tests/version.test.js` | The version and package name come only from `package.json`; the advertised matrix matches `engines.dsh` |
| `tests/tool-filter.test.js` | `disabledTools` matching (wildcards, literals, case) and the partition of one generation |
| `tests/skill.test.js` | Frontmatter parsing of the shipped `SKILL.md` and `skills/` workflows, multi-skill registration/disposal, duplicate names and failure paths |
| `tests/command-grammar.test.js` | `/flowus` grammar, including `upload <page_id>` |
| `tests/tool-policy.test.js` | Write-guardrail decisions: read-only denial, dangerous-mode matching, all-writes approval, reads and no-Agent calls allowed |
| `tests/upload.test.js` | Attachment reads (image/file/fallback/limits/cancel) and the upload transaction (create → storage upload → append, transaction validation, redaction, timeout, partial-failure continuation) |
| `tests/store.test.js` | Atomic writes for the state file (harness primitives and the local fallback), cross-instance serialization, corruption quarantine and leftover pruning |
| `tests/oauth-provider.test.js` | `OAuthClientProvider` semantics, the issuer binding (a credential is never presented to another authorization server) and state invalidation scopes |
| `tests/callback-server.test.js` | Callback validation (state, code, error, port fallback, abort) |
| `tests/login.test.js` | The two-leg exchange with an injected `authImpl` (no network): success, already-authorized short circuit, no authorization URL, no exchange, browser disabled, cancellation, timeout, stale-redirect invalidation |
| `tests/browser.test.js` | Shell-free browser launch and candidate fallback |
| `tests/tool-bridge.test.js` | MCP JSON Schema to DSH parameter DSL, plus the output contract checked with DSH's own schema compiler |
| `tests/text-bound.test.js` | Truncation edges for results and instructions: head and tail kept, omission stated, no split surrogate pair, `0` disables the bound |
| `tests/http-api.test.js` | Settings-page host API: `auth: 'required'` routes, owner-peer check, legacy guard, method guard, `{ ok, snapshot }` envelope, error path |
| `tests/scope.test.js` | Per-session page scope: sanitization and deduplication, persisted document, target-id extraction, allow/deny decisions, search/list/directory filtering and canonical value rebuild |
| `tests/scope-api.test.js` | Page-scope host API: `auth: 'required'`, method guard, sessionId validation, GET/POST parsing, `{ ok, snapshot }` envelope and error path |
| `tests/client-bundle.test.js` | Browser half: `__ModuleLoader__` registration contract, dictionary key parity, slot registration (settings page, tool rows, composer page-scope control), host-route path cross-check, write-policy/skills view model, one full render and pre-policy snapshot compatibility |
| `tests/mcp-session.test.js` | Result normalization, concurrency-rejection detection, the serial queue (ordering, concurrency bound, failure isolation) and authorization-error classification |
| `tests/plugin-apply.test.js` | Activation in a real cordis context, config defaults and validation, the command surface (including the attachment restriction and upload error paths), multi-skill registration and disposal, page-scope routes and persistence |
| `tests/plugin-real-services.test.js` | Activation against the shipped `ToolRuntime`, the host tool root registry (0.3.0) / executor (0.2.x), `CommandRuntime` and `SystemPrompt`: command registration, prompt-section assembly, tool registration and the full execution pipeline (argument validation, output contract, error path), adapted to the dispatch contracts either side of 0.2.2 and of 0.3.0 |
| `tests/flowus-live.test.js` | Metadata discovery against the live endpoint, the PKCE authorization URL and the error mapping for an unauthorized connection |

Distribution from a modified checkout:

```powershell
npm pack --pack-destination "$env:USERPROFILE\.dsh\profiles\web"
dsh plugin --profile web add "file:./blksword-dsh-flowus-0.5.1.tgz"
```

Formal publication is described under Releasing.

### Verifying against another runtime

The suite resolves `@deepseek-ai/*` through per-package links under `node_modules\@deepseek-ai`. To verify a different runtime, run `node scripts/link-runtime-packages.mjs <path-to-dsh>` against the target release (the script prunes links left over by the previous runtime that the new one does not need), then re-run `npm run typecheck` and `node --test`. The differences that matter:

- **Dependency layout.** `0.2.0-rc.2` and `0.2.2-rc.5` nest their dependencies under `<dsh>\node_modules\@deepseek-ai\...`, whereas `0.2.1-alpha.1`, `0.2.1-alpha.2` and `0.3.0-rc.2` hoist them to `<runtime>\node_modules\@deepseek-ai\...`, with no nested directory. The script has a fallback for both layouts.
- **`./invariant` subpaths were removed.** `@deepseek-ai/dsh-tools/invariant`, `dsh-commands/invariant` and `dsh-system-prompt/invariant` (and their `lib/invariant.js` files) exist in `0.2.0-rc.2` and were removed in `0.2.1-alpha.1`. This plugin imports package roots only; such deep imports must not be added.
- **The 0.3.0 Node floor.** 0.3.0 declares `^24.22.3 || >=26.13.1`; CI pins Node 24.22.3 for it and keeps Node 22 for the older releases. A local 24.14.0 also passes the suite and boots (npm only warns about engines), but that should not lower the declared floor.

## Releasing

npm now splits publishing into "stage, then approve". On an account with 2FA enabled, a plain `npm publish` fails:

```
npm error 403 Two-factor authentication or granular access token with bypass 2fa enabled is required to publish packages.
```

The working flow (npm ≥ 12; use `npx npm@12` when the local CLI is 11.x):

```powershell
npm run check                                                       # typecheck + offline suite
npx npm@12 stage publish --registry https://registry.npmjs.org       # upload to the staging area
npx npm@12 stage list    --registry https://registry.npmjs.org       # read the stage id
```

Approval must be performed by a **maintainer session with 2FA**; a CLI that cannot complete a WebAuthn ceremony always receives a 404:

- Web: npmjs.com → avatar menu → **Staged Packages** → Approve → complete the verification;
- CLI (authenticator-app users): `npx npm@12 stage approve <stage-id> --otp=<six digits> --registry https://registry.npmjs.org`.

Once approved, `latest` moves to that version immediately:

```powershell
npm view @blksword/dsh-flowus version --registry https://registry.npmjs.org
dsh plugin --profile web remove @blksword/dsh-flowus
dsh plugin --profile web add @blksword/dsh-flowus@latest
```

### Publishing without npm

Pushing a `v*` tag publishes the GitHub release (see [.github/workflows/release.yml](.github/workflows/release.yml)): the body comes from CHANGELOG, the attachment is the packed tarball, and the install block picks the GitHub, tarball or npm form depending on whether the registry already serves the version. A release therefore works while npm publishing is blocked:

```powershell
git push origin main
git push origin v0.5.1
```

`dsh plugin add` is the only supported installation path: the loader resolves the package from the profile's `node_modules`, and the client half is served from the package's `exports["./client"]`.

## Troubleshooting

| Symptom | Resolution |
| --- | --- |
| The `/flowus` command is unknown | The plugin is not loaded. Verify that `dsh.profile.bundles` contains `@blksword/dsh-flowus`, then restart `dsh web` |
| No FlowUs page in the settings panel | Same cause: the client entry graph is composed at process start. Restart `dsh web` and reload the browser page |
| A settings-page action returns 401 | Page requests require the login cookie. Open the GUI from the `?token=` URL printed by `dsh web` |
| A settings-page action returns 403 | On 0.3.0 the settings API admits only the local owner peer; open the settings page in a local browser, not from a cross-origin page or a shared view |
| A write is denied (`APPROVAL_UNAVAILABLE` / `APPROVAL_REJECTED`) | The session has no approval channel (headless/CI) or its `approvalPolicy` is `never`. Turn `writeApproval` off, switch to `readOnly`, or use a Web/Desktop session with an approval UI |
| No tools after authorization | Run `/flowus reload`, then inspect the error line in `/flowus status` or on the settings page; with `readOnly` or `disabledTools` active, write tools are intentionally not published |
| `/flowus upload` says there are no attachments | Attach files/images in the composer first, then send `/flowus upload <page_id>`; only the `upload` verb accepts attachments, and other verbs reject them |
| `/flowus upload` fails | Read the short error in the failure list; exceeding `uploadMaxBytes` / `uploadTimeoutMs` or a storage rejection names the limit or HTTP status. The upload URL and headers are deliberately never printed |
| Port 42813 is in use | The plugin falls back to an ephemeral port and labels it as a fallback in the log, in the `/flowus login` output and on the settings page. The redirect URI changes with the port, so this login needs a new client registration and may reach the registration rate limit. Configure a different fixed `callbackPort` |
| Registration throttled (`too_many_requests`) | Retry the authorization later. The plugin reuses an existing registration, so registration is normally required only once |
| The browser did not open | The authorization URL is printed by the command and displayed on the settings page and can be opened manually |
| Tool-name conflict | Change `serverName` (for example to `flowus2`); the tool namespace changes accordingly |

## Known limitations

- Image and audio content blocks are not rendered inline; they are presented as placeholder text. FlowUs tools are predominantly text- and JSON-oriented.
- The MCP task extension is not supported: tools declaring `execution.taskSupport === "required"` are skipped and the reason is logged.
- MCP prompts are not registered as native host prompts (0.3.0 has no shared prompts surface); they are shown only on demand through `/flowus prompt`. MCP resources are registered when the host exposes `ctx.mcpResources`, and are skipped automatically on hosts without that service such as 0.2.x.
- The settings page provides state reporting and authorization/connection operations only. There is no interactive per-tool switch; tool visibility and write policy are decided in configuration through `disabledTools`, `maxTools`, `readOnly` and `writeApproval`.
- `writeApproval` depends on the host's approval channel; headless/CI compositions without an approval UI fail closed (the write is denied) — use `readOnly` or leave the switch off there.
- `/flowus upload` accepts composer attachments only (it reads no arbitrary local path and exposes no model-callable upload tool); one command targets one page, attachments upload sequentially, and exporting from FlowUs to the workspace is not supported yet.
- The Web FlowUs tool rows depend on the host's `tool.call.toolview` slot (available since 0.3.0); older hosts fall back to the generic tool row. Since 0.5.0 the conversation row no longer shows raw output, JSON, ids or bare URLs; the full result returned to the model is unaffected.
- The page scope matches page/database/mind-map ids exactly; block-level tools accept only a selected page id as `block_id` (the page root block) and reject nested block ids — use `flowus_get_page_markdown` to read page content; calls whose target cannot be determined are denied. The scope controls visibility only; writes remain governed by `readOnly` / `writeApproval`.
- The settings page uses root-relative `/flowus/api`, so it does not work under Desktop `file://` or a path-prefixed mount (unchanged since 0.2.2).
- The bundled skills depend on the host's `ctx.skills.register()`. A host without that service still runs the plugin; the model simply does not see the manuals.
- The first authorization must be confirmed by a user in a browser, which is inherent to the OAuth authorization-code flow.

## Repository layout

```
dsh-flowus/
├─ cordis.patch.yml      # bundle layer: inserts the flowus plugin row and defaults
├─ package.json          # dsh.bundle.patch, dsh.client, peer dependencies, publish whitelist
├─ icon.svg
├─ locale/               # display name and summary for the plugin list (en/zh)
│  ├─ en.json
│  └─ zh.json
├─ skills/               # bundled workflow skills (weekly-report / meeting-notes / trash-restore)
├─ lib/
│  ├─ index.js           # plugin entry: Config, apply, tool publishing, /flowus, prompt section, page routes
│  ├─ http-api.js        # settings-page host JSON API (/flowus/api/*; 0.3.0 auth:required + owner peer, 0.2.x requestRejection)
│  ├─ scope-api.js       # composer page-scope host API (/flowus/api/scope*)
│  ├─ scope.js           # per-session page scope: sanitization, target extraction, call decisions and result filtering
│  ├─ client.js          # browser half: __ModuleLoader__ bundle registering the settings page, FlowUs tool rows and the composer page-scope control
│  ├─ login.js           # two-leg authorization-code orchestration
│  ├─ oauth-provider.js  # the SDK's OAuthClientProvider implementation, token summary and expiry checks
│  ├─ callback-server.js # one-shot loopback redirect receiver
│  ├─ browser.js         # shell-free browser launch with Windows candidate fallback
│  ├─ mcp-session.js     # MCP session: connect, discover, call, resources/prompts, normalize results
│  ├─ mcp-resources.js   # MCP resource provider and prompt formatting (for /flowus prompt)
│  ├─ tool-bridge.js     # MCP JSON Schema to DSH defineTool conversions (host: independent)
│  ├─ tool-names.js      # mcp__<server>__<raw> naming contract
│  ├─ command-grammar.js # /flowus grammar (including upload)
│  ├─ store.js           # private state file (atomic, serialized)
│  ├─ skill.js           # registers the shipped SKILL.md and skills/ workflows as runtime skills
│  ├─ tool-filter.js     # tool visibility: disabledTools matching and partitioning
│  ├─ tool-policy.js     # write guardrails: readOnly / writeApproval decisions
│  ├─ upload.js          # attachment reads and the FlowUs upload transaction (create → bytes → append)
│  ├─ version.js         # the single version source (reads package.json)
│  └─ services.d.ts      # host service type augmentations (typecheck only)
├─ types/browser-shims/  # type shims for the browser half (react, primitives, window)
├─ tsconfig.client.json  # the browser half's own typecheck program
└─ tests/                # offline tests and optional live smoke tests
```

## License

Apache-2.0. See [LICENSE](./LICENSE).
