/**
 * Grammar of the human-facing `/flowus` command.
 *
 * Parsing is deliberately total and pure: the handler renders exactly one
 * result from the parsed intent, and every unrecognized shape yields `help`
 * with the usage text rather than throwing.
 *
 * @module dsh-flowus/command-grammar
 */

/** Usage text shared by every help-shaped outcome. */
export const USAGE = [
  'Usage: /flowus [status|login|logout|tools|call <tool> [jsonArgs]|upload <page_id>|reload|help]',
  '',
  '  status            show authorization and tool-sync state',
  '  login             open the FlowUs authorization page in your browser',
  '  logout            delete the stored FlowUs credentials',
  '  tools             list the FlowUs tools currently visible to the model',
  '  call <tool> [json]  call one FlowUs tool directly (tools list names)',
  '  upload <page_id>  upload the files attached in the composer to one page',
  '  prompt [name] [json]  list server prompts, or show one prompt with JSON arguments',
  '  reload            reconnect and re-sync the FlowUs tool list',
  '  help              this text',
  '',
  'Attach files in the composer before sending /flowus upload <page_id>;',
  'the upload runs in the host so the upload URL never reaches the model.',
].join('\n');

/** Intent kinds owned by `/flowus`. */
export const FLOWUS_COMMAND_KINDS = Object.freeze([
  'status',
  'login',
  'logout',
  'tools',
  'call',
  'upload',
  'prompt',
  'reload',
  'help',
]);

/**
 * One parsed `/flowus` intent. A discriminated union so a `switch` on
 * `kind` narrows each verb's payload (for example `upload`'s `pageId`).
 * @typedef {{ kind: 'status' } | { kind: 'login' } | { kind: 'logout' } | { kind: 'tools' } | { kind: 'reload' } | { kind: 'help', reason?: string } | { kind: 'call', tool: string, args: Record<string, unknown> } | { kind: 'upload', pageId: string } | { kind: 'prompt', name?: string, args: Record<string, unknown> }} FlowusCommandIntent
 */

/**
 * Split one invocation's verbatim trailing input into a command intent.
 * @param rawInput - the exact text following `/flowus` (separator whitespace included).
 * @returns {FlowusCommandIntent} a closed intent object; `help` carries an optional reason.
 */
export function parseFlowusCommand(rawInput) {
  const input = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (input.length === 0) return { kind: 'status' };
  const [verb, ...rest] = input.split(/\s+/u);
  const control = verb.toLowerCase();
  const tail = rest.join(' ');
  switch (control) {
    case 'status':
      return tail.length === 0 ? { kind: 'status' } : { kind: 'help', reason: 'status takes no arguments' };
    case 'login':
    case 'auth':
      return tail.length === 0 ? { kind: 'login' } : { kind: 'help', reason: 'login takes no arguments' };
    case 'logout':
    case 'signout':
      return tail.length === 0 ? { kind: 'logout' } : { kind: 'help', reason: 'logout takes no arguments' };
    case 'tools':
      return tail.length === 0 ? { kind: 'tools' } : { kind: 'help', reason: 'tools takes no arguments' };
    case 'reload':
    case 'refresh':
      return tail.length === 0 ? { kind: 'reload' } : { kind: 'help', reason: 'reload takes no arguments' };
    case 'help':
      return { kind: 'help' };
    case 'upload': {
      if (rest.length === 0) return { kind: 'help', reason: 'upload needs a target page id' };
      if (rest.length > 1) return { kind: 'help', reason: 'upload takes exactly one page id' };
      return { kind: 'upload', pageId: rest[0] };
    }
    case 'prompt': {
      if (rest.length === 0) return { kind: 'prompt', args: {} };
      const [name, ...jsonParts] = rest;
      const json = jsonParts.join(' ').trim();
      if (json.length === 0) return { kind: 'prompt', name, args: {} };
      try {
        const parsed = JSON.parse(json);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { kind: 'help', reason: 'prompt arguments must be a JSON object' };
        }
        return { kind: 'prompt', name, args: parsed };
      } catch {
        return { kind: 'help', reason: 'prompt arguments are not valid JSON' };
      }
    }
    case 'call': {
      if (rest.length === 0) return { kind: 'help', reason: 'call needs a tool name' };
      const [tool, ...jsonParts] = rest;
      const json = jsonParts.join(' ').trim();
      if (json.length === 0) return { kind: 'call', tool, args: {} };
      try {
        const parsed = JSON.parse(json);
        if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
          return { kind: 'help', reason: 'call arguments must be a JSON object' };
        }
        return { kind: 'call', tool, args: parsed };
      } catch {
        return { kind: 'help', reason: 'call arguments are not valid JSON' };
      }
    }
    default:
      return { kind: 'help', reason: `unknown subcommand ${JSON.stringify(verb)}` };
  }
}
