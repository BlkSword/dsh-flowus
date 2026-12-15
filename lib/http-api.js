/**
 * The plugin's browser-facing JSON API.
 *
 * The settings page is a browser module, so it cannot call host methods
 * directly; this module exposes one small JSON surface on the composition's
 * own HTTP server instead of a custom RPC namespace. That keeps the browser
 * half dependency-free (`fetch` only) and reuses the composition's existing
 * trust fence instead of rolling a second one.
 *
 * DSH 0.3.0 moved that fence into the WebServer: a route declares
 * `auth: 'required'`, admission happens before the handler, and the admitted
 * peer arrives as the handler's third argument. Older hosts ignore `auth` and
 * expose `ctx.connection.requestRejection(req)` instead, so the route keeps a
 * caller-supplied `guard` that runs first whenever one is provided. Either way
 * no FlowUs state is read and no login is started for an unauthenticated or
 * foreign-origin caller.
 *
 * Every action answers with the complete status snapshot, so the page renders
 * one shape for every button and never has to reconcile partial responses.
 *
 * @module dsh-flowus/http-api
 */

/** Route prefix owned by this plugin. */
export const API_PREFIX = '/flowus/api';

/**
 * The route table: one exact path, one method, one controller action.
 * @type {ReadonlyArray<{ path: string, method: 'GET' | 'POST', action: 'status' | 'login' | 'loginCancel' | 'logout' | 'reload' }>}
 */
export const API_ROUTES = Object.freeze([
  Object.freeze({ path: `${API_PREFIX}/status`, method: 'GET', action: 'status' }),
  Object.freeze({ path: `${API_PREFIX}/login`, method: 'POST', action: 'login' }),
  Object.freeze({ path: `${API_PREFIX}/login-cancel`, method: 'POST', action: 'loginCancel' }),
  Object.freeze({ path: `${API_PREFIX}/logout`, method: 'POST', action: 'logout' }),
  Object.freeze({ path: `${API_PREFIX}/reload`, method: 'POST', action: 'reload' }),
]);

/**
 * Render one failure for a client that may not share this process's Error
 * prototype (the browser reads `error` as a string).
 * @param {unknown} error
 * @returns {string}
 */
function errorMessage(error) {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Write one JSON response that no cache may reuse.
 * @param {import('node:http').ServerResponse} res
 * @param {number} status
 * @param {unknown} payload
 */
export function sendJson(res, status, payload) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(JSON.stringify(payload));
}

/**
 * Build the registrable routes for a controller.
 *
 * @param {object} options
 * @param {{ status: () => Promise<object>, login: () => Promise<object>, loginCancel: () => Promise<object>, logout: () => Promise<object>, reload: () => Promise<object> }} options.controller
 *   Every action resolves to the same status snapshot.
 * @param {(req: import('node:http').IncomingMessage, peer?: { principal?: { kind?: string } }) => number | undefined} options.guard
 *   The composition's trust fence: a status code to answer, or `undefined` to
 *   proceed. On hosts that enforce `auth` in the WebServer it still runs, with
 *   the admitted peer, to keep the surface owner-only; on older hosts it is the
 *   legacy `requestRejection` check. Omission fails closed (401).
 * @param {(message: string) => void} [options.log]
 * @param {(error: unknown) => string} [options.describeError] - turns one failure
 *   into the text the browser reads; the default is the raw message, and the
 *   plugin passes a version that keeps gateway HTML out of the page.
 * @returns {Array<{ kind: 'exact', path: string, auth: 'required', handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse, peer?: { principal?: { kind?: string } }) => Promise<void> }>}
 */
export function createApiRoutes(options) {
  const { controller } = options;
  const guard = typeof options.guard === 'function' ? options.guard : () => 401;
  const log = options.log ?? (() => {});
  const describeError = options.describeError ?? errorMessage;
  return API_ROUTES.map(({ path, method, action }) => ({
    kind: 'exact',
    path,
    // DSH 0.3.0+: the WebServer enforces this before the handler runs. Older
    // hosts ignore the field and rely on the guard below.
    auth: 'required',
    /**
     * @param {import('node:http').IncomingMessage} req
     * @param {import('node:http').ServerResponse} res
     * @param {{ principal?: { kind?: string } }} [peer]
     */
    handler: async (req, res, peer) => {
      const rejection = guard(req, peer);
      if (rejection !== undefined) {
        res.statusCode = rejection;
        res.end();
        return;
      }
      if (req.method !== method) {
        res.statusCode = 405;
        res.setHeader('allow', method);
        res.end();
        return;
      }
      // These endpoints take no body; drain anything sent so the socket is reusable.
      req.resume();
      try {
        const snapshot = await controller[action]();
        sendJson(res, 200, { ok: true, snapshot });
      } catch (error) {
        const message = describeError(error);
        log(`flowus: ${method} ${path} failed: ${message}`);
        sendJson(res, 200, { ok: false, error: message });
      }
    },
  }));
}
