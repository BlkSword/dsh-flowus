/**
 * Browser-facing routes for the per-conversation FlowUs page scope.
 *
 * Kept beside the settings API but separate from it: these routes accept a
 * session id and a small JSON body, while the settings routes are body-less
 * actions returning the status snapshot. They use the same WebServer trust
 * fence (`auth: 'required'` plus the owner-only guard).
 *
 * @module dsh-flowus/scope-api
 */

import { API_PREFIX, sendJson } from './http-api.js';

/** Route table for the composer scope picker. */
export const SCOPE_API_ROUTES = Object.freeze([
  Object.freeze({ path: `${API_PREFIX}/scope`, method: 'GET', action: 'scope' }),
  // DSH WebServer rejects a duplicate (kind, path), so the write action has its own path.
  Object.freeze({ path: `${API_PREFIX}/scope/set`, method: 'POST', action: 'setScope' }),
  Object.freeze({ path: `${API_PREFIX}/scope/clear`, method: 'POST', action: 'clearScope' }),
]);

/** Maximum accepted JSON body size for a scope update. */
export const SCOPE_BODY_MAX_BYTES = 64 * 1024;

/** @param {unknown} error */
function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Read and parse one small JSON request body.
 * @param {import('node:http').IncomingMessage & { body?: unknown }} req
 * @returns {Promise<unknown>}
 */
async function readJsonBody(req) {
  if (req.body !== undefined) return req.body;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    size += buffer.length;
    if (size > SCOPE_BODY_MAX_BYTES) throw new Error('request body is too large');
    chunks.push(buffer);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (text.length === 0) return {};
  return JSON.parse(text);
}

/**
 * Build the registrable scope routes.
 * @param {object} options
 * @param {{ scope: (input: { sessionId: string, includeAvailable?: boolean }) => Promise<object>, setScope: (input: { sessionId: string, pages: unknown }) => Promise<object>, clearScope: (input: { sessionId: string }) => Promise<object> }} options.controller
 * @param {(req: import('node:http').IncomingMessage, peer?: { principal?: { kind?: string } }) => number | undefined} options.guard
 * @param {(message: string) => void} [options.log]
 * @param {(error: unknown) => string} [options.describeError]
 * @returns {Array<{ kind: 'exact', path: string, auth: 'required', handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: { principal?: { kind?: string } }) => Promise<void> }>}
 */
export function createScopeRoutes(options) {
  const { controller } = options;
  const guard = typeof options.guard === 'function' ? options.guard : () => 401;
  const log = options.log ?? (() => {});
  const describeError = options.describeError ?? errorMessage;
  return SCOPE_API_ROUTES.map(({ path, method, action }) => ({
    kind: 'exact',
    path,
    auth: 'required',
    /** @param {import('node:http').IncomingMessage} req @param {import('node:http').ServerResponse} res @param {{ principal?: { kind?: string } }} [peer] */
    handler: async (req, res, peer) => {
      const rejection = guard(req, peer);
      if (rejection !== undefined) { res.statusCode = rejection; res.end(); return; }
      if (req.method !== method) { res.statusCode = 405; res.setHeader('allow', method); res.end(); return; }
      try {
        /** @type {any} */
        let input;
        if (method === 'GET') {
          req.resume?.();
          const url = new URL(req.url ?? '/', 'http://localhost');
          const sessionId = url.searchParams.get('sessionId') ?? '';
          if (sessionId.length === 0) { sendJson(res, 400, { ok: false, error: 'sessionId is required' }); return; }
          input = { sessionId, includeAvailable: url.searchParams.get('available') === '1' };
        } else {
          const body = await readJsonBody(req);
          if (body === null || typeof body !== 'object' || Array.isArray(body)) { sendJson(res, 400, { ok: false, error: 'JSON object body is required' }); return; }
          const record = /** @type {Record<string, any>} */ (body);
          const sessionId = typeof record.sessionId === 'string' ? record.sessionId : '';
          if (sessionId.length === 0) { sendJson(res, 400, { ok: false, error: 'sessionId is required' }); return; }
          input = action === 'setScope' ? { sessionId, pages: record.pages } : { sessionId };
        }
        const snapshot = await controller[action](input);
        sendJson(res, 200, { ok: true, snapshot });
      } catch (error) {
        const message = describeError(error);
        log(`flowus: ${method} ${path} failed: ${message}`);
        sendJson(res, 200, { ok: false, error: message });
      }
    },
  }));
}