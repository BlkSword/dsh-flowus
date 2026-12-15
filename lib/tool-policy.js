/**
 * Write guardrails for FlowUs tools: read-only mode and write approval.
 *
 * The FlowUs server publishes read/write hints, but nothing stops a model from
 * calling an overwriting tool on its own. This module turns the plugin's
 * configuration into a pure decision for one tool call; `lib/index.js` feeds
 * that decision to the host's `tools/pre-execute` pipeline, which either
 * allows the call, denies it, or asks the user through the host's approval
 * surface (`ctx.approval`).
 *
 * Two independent knobs:
 *
 * - `readOnly`: write tools are not published at all; this is the hard
 *   backstop for a call that still reaches the pipeline (for example a tool
 *   generation published before the config changed).
 * - `writeApproval`: `off` (default), `dangerous` (overwrite/structural
 *   calls matching `dangerousTools`), or `all` (every non-read-only tool).
 *
 * Approval is only asked when the call belongs to an Agent (`exec.agent`).
 * Standalone service calls and `/flowus call` have no conversation to ask in;
 * `/flowus call` is a human-typed invocation and is exempt by design, while
 * read-only mode still blocks it.
 *
 * @module dsh-flowus/tool-policy
 */

import { createToolFilter } from './tool-filter.js';

/** Accepted `writeApproval` modes. */
export const WRITE_APPROVAL_MODES = Object.freeze(['off', 'dangerous', 'all']);

/**
 * Patterns that make a write "dangerous" for `writeApproval: 'dangerous'`.
 *
 * FlowUs deletion is a recoverable trash (`trash_*` / `restore_*`), whereas
 * overwrite-style updates have no version history and are the really risky
 * ones; both families are included. Patterns match the public or raw name and
 * accept `*`, like `disabledTools`.
 */
export const DEFAULT_DANGEROUS_TOOLS = Object.freeze([
  '*update*',
  '*mutate*',
  '*edit*',
  '*move*',
  '*trash*',
  '*restore*',
]);

/** Stable error codes surfaced through the tool pipeline. */
export const FLOWUS_READ_ONLY_CODE = 'FLOWUS_READ_ONLY';
export const FLOWUS_WRITE_APPROVAL_CODE = 'FLOWUS_WRITE_APPROVAL';

/**
 * Validate one configured mode, falling back to `off` for an unknown value
 * (the schema already rejects it; this keeps direct callers safe).
 * @param {unknown} value
 * @returns {'off' | 'dangerous' | 'all'}
 */
export function normalizeWriteApproval(value) {
  return value === 'dangerous' || value === 'all' ? value : 'off';
}

/**
 * Build the decision function for one plugin configuration.
 * @param {object} options
 * @param {string} [options.serverName] - tool namespace segment.
 * @param {boolean} [options.readOnly] - hide write tools and deny any that slip through.
 * @param {'off' | 'dangerous' | 'all'} [options.writeApproval] - approval mode.
 * @param {readonly string[]} [options.dangerousTools] - patterns for the dangerous mode.
 * @returns {{
 *   readOnly: boolean,
 *   writeApproval: 'off' | 'dangerous' | 'all',
 *   dangerousTools: string[],
 *   matchesDangerous: (names: { publicName: string, rawName?: string }) => boolean,
 *   decide: (input: { publicName: string, rawName?: string, readOnly?: boolean, hasAgent?: boolean }) => object,
 * }}
 */
export function createWritePolicy(options = {}) {
  const readOnly = options.readOnly === true;
  const writeApproval = normalizeWriteApproval(options.writeApproval);
  const dangerousTools = (Array.isArray(options.dangerousTools) ? options.dangerousTools : DEFAULT_DANGEROUS_TOOLS).filter(
    (pattern) => typeof pattern === 'string' && pattern.trim().length > 0,
  );
  const isDangerous = createToolFilter(dangerousTools);

  /** @param {{ publicName: string, rawName?: string, readOnly?: boolean, hasAgent?: boolean }} input */
  const decide = (input) => {
    const publicName = typeof input.publicName === 'string' ? input.publicName : '';
    const rawName = typeof input.rawName === 'string' ? input.rawName : '';
    const toolIsReadOnly = input.readOnly === true;

    if (readOnly && !toolIsReadOnly) {
      return {
        kind: 'deny',
        reason:
          `FlowUs is in read-only mode; "${publicName}" can change the workspace. ` +
          'Disable readOnly in the flowus config to allow writes.',
        info: { name: 'FlowUsWritePolicy', code: FLOWUS_READ_ONLY_CODE },
      };
    }

    if (toolIsReadOnly || writeApproval === 'off' || input.hasAgent !== true) return { kind: 'allow' };

    const dangerous = writeApproval === 'dangerous' && isDangerous({ publicName, rawName });
    if (writeApproval === 'all' || dangerous) {
      return {
        kind: 'ask',
        reason:
          `FlowUs write approval: "${publicName}" can change or overwrite workspace content. ` +
          'Approve this call only if it matches what the user asked for.',
        info: { name: 'FlowUsWritePolicy', code: FLOWUS_WRITE_APPROVAL_CODE },
        displayReason: {
          en: 'Approve this FlowUs write?',
          zh: '确认允许这次 FlowUs 写入吗？',
        },
      };
    }

    return { kind: 'allow' };
  };

  return {
    readOnly,
    writeApproval,
    dangerousTools: [...dangerousTools],
    matchesDangerous: (names) => isDangerous({ publicName: names.publicName ?? '', rawName: names.rawName ?? '' }),
    decide,
  };
}
