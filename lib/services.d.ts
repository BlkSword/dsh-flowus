/**
 * Type-only references that pull the host's Cordis service augmentations into
 * the program.
 *
 * `lib/index.js` reaches `ctx.commands`, `ctx.systemPrompt`, `ctx.webServer`,
 * `ctx.connection`, `ctx.skills` and `ctx.mcpResources`. Each of those is a `declare module
 * '@deepseek-ai/cordis' { interface Context { ... } }` augmentation living in
 * the package that owns the service, and TypeScript only loads it when
 * something references that package. Importing them here — with no runtime
 * effect, in a declaration file — is what lets the entry point be typechecked
 * at all; the services themselves arrive from the composition at runtime.
 *
 * Every one of these is a DSH-hosted package and none of them is installed by
 * this plugin: the runtime under test supplies them.
 */

import '@deepseek-ai/dsh-commands';
import '@deepseek-ai/dsh-system-prompt';
import '@deepseek-ai/dsh-host-webserver';
import '@deepseek-ai/dsh-client-connection';
import '@deepseek-ai/dsh-skill';
import '@deepseek-ai/dsh-mcp-resources';
