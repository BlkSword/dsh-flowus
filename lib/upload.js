/**
 * Host-side FlowUs attachment upload engine.
 *
 * FlowUs exposes file upload as a one-shot transaction split across two MCP
 * tools and one client-side HTTP request:
 *
 * 1. `flowus_create_file_upload` reserves a fresh object key and returns
 *    `{ method, upload_url, headers, oss_name, size }`.
 * 2. The MCP client — this plugin — must PUT/POST the exact bytes to
 *    `upload_url` with those `headers` and require a 2xx response.
 * 3. `flowus_append_hosted_file` attaches the object using the *same*
 *    `oss_name` and `size`; a second create call would mint a new key and the
 *    old transaction could never be appended.
 *
 * `upload_url` and `headers` are temporary credentials for that one object
 * write. They are kept inside {@link uploadBytesToPage} and are never logged,
 * returned, or echoed in an error message; any error text that might contain
 * them is scrubbed before it leaves this module. Error strings are also
 * bounded, so a gateway HTML page cannot flood a command result.
 *
 * The module is deliberately dependency-free (Node built-ins, global
 * `fetch`, and injected fakes) so it can be exercised offline and typechecks
 * against both 0.2.2 and 0.3.0 runtimes.
 *
 * @module dsh-flowus/upload
 */

import { readFile as readFileFromDisk, stat as statFromDisk } from 'node:fs/promises';

/** Default per-attachment ceiling: 20 MiB, matching FlowUs's own hosted-file cap. */
export const DEFAULT_UPLOAD_MAX_BYTES = 20 * 1024 * 1024;

/** Default wall-clock budget for one complete upload transaction (2 minutes). */
export const DEFAULT_UPLOAD_TIMEOUT_MS = 120_000;

/** Raw MCP tool names that make up the upload transaction. */
const CREATE_UPLOAD_TOOL = 'flowus_create_file_upload';
const APPEND_HOSTED_FILE_TOOL = 'flowus_append_hosted_file';

/** Longest message {@link sanitizeUploadError} returns. */
const MAX_ERROR_CHARS = 300;

/** Attachment-provider error codes that mean "streamed reads are not available". */
const STREAM_UNSUPPORTED_CODES = new Set([
  'ATTACHMENT_FILES_UNSUPPORTED',
  'ENOTSUP',
  'ENOSYS',
  'ERR_METHOD_NOT_IMPLEMENTED',
  'ERR_NOT_IMPLEMENTED',
]);

/** Error codes that classifyFailure()/isAuthRequired() read and that are safe to copy onto a wrapped failure. */
const SAFE_ERROR_CODES = new Set([
  'FLOWUS_AUTH_REQUIRED',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'EAI_AGAIN',
  'ENOTFOUND',
  'EPIPE',
  'UND_ERR_SOCKET',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
]);

/** Errors built by this module are already sanitized; the outer catch rethrows them untouched. */
const safeErrors = new WeakSet();

/** Extension -> MIME type for FileBlock uploads (the extension is the only hint available). */
const EXTENSION_CONTENT_TYPES = Object.freeze({
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  bmp: 'image/bmp',
  ico: 'image/x-icon',
  pdf: 'application/pdf',
  txt: 'text/plain',
  md: 'text/markdown',
  markdown: 'text/markdown',
  csv: 'text/csv',
  tsv: 'text/tab-separated-values',
  json: 'application/json',
  xml: 'application/xml',
  html: 'text/html',
  htm: 'text/html',
  css: 'text/css',
  js: 'text/javascript',
  mjs: 'text/javascript',
  cjs: 'text/javascript',
  yaml: 'application/yaml',
  yml: 'application/yaml',
  ics: 'text/calendar',
  vcf: 'text/vcard',
  zip: 'application/zip',
  gz: 'application/gzip',
  tar: 'application/x-tar',
  '7z': 'application/x-7z-compressed',
  rar: 'application/vnd.rar',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  ogg: 'audio/ogg',
  m4a: 'audio/mp4',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  webm: 'video/webm',
  mov: 'video/quicktime',
  avi: 'video/x-msvideo',
  mkv: 'video/x-matroska',
});

/** Image media types whose default attachment filename extension is known. */
const IMAGE_EXTENSIONS = Object.freeze({
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
});

/**
 * Durable image attachment reference (the fields this module reads).
 * @typedef {object} ImageAttachmentLike
 * @property {string} attachmentId
 * @property {string} mediaType
 * @property {number} [bytes]
 * @property {number} [width]
 * @property {number} [height]
 * @property {string} [name]
 */

/**
 * Durable verbatim file attachment reference (the fields this module reads).
 * @typedef {object} FileAttachmentLike
 * @property {string} attachmentId
 * @property {string} name
 * @property {number} [bytes]
 */

/**
 * A DSH content block carrying an attachment. Only `image` and `file` blocks
 * can be uploaded to FlowUs.
 * @typedef {{ type: 'image', attachment: ImageAttachmentLike, offloaded?: boolean } | { type: 'file', attachment: FileAttachmentLike }} AttachmentBlock
 */

/**
 * Structural subset of the host `ctx.attachments` service (`AttachmentStore`).
 * Optional so a host without attachment support degrades to a clear error.
 * @typedef {object} AttachmentStoreLike
 * @property {(ref: ImageAttachmentLike, signal?: AbortSignal) => Promise<{ data: Uint8Array }>} [readImage]
 * @property {(ref: FileAttachmentLike, signal?: AbortSignal) => AsyncIterable<Uint8Array>} [readFileStream]
 * @property {(ref: FileAttachmentLike) => string | undefined} [fileHostPath]
 */

/**
 * Host-file reader used when streamed reads are unsupported. The default reads
 * the path with `node:fs/promises` after a size check; tests (or a host with
 * its own file service) may inject one. It receives the host path and
 * `{ signal, maxBytes }`.
 * @typedef {(hostPath: string, options: { signal?: AbortSignal, maxBytes: number }) => Uint8Array | Promise<Uint8Array>} ReadHostFile
 */

/**
 * Result shape of the plugin's `callTool` bridge.
 * @typedef {object} ToolCallResult
 * @property {string} text
 * @property {unknown[]} [blocks]
 * @property {unknown} [structuredContent]
 * @property {boolean} [isError]
 */

/**
 * Raw MCP tool call, as exposed by `FlowusMcpSession.callTool`.
 * @typedef {(rawName: string, args: Record<string, unknown>, options: { signal?: AbortSignal }) => Promise<ToolCallResult>} UploadCallTool
 */

/**
 * Fetch request built for the storage PUT/POST.
 * @typedef {object} UploadFetchInit
 * @property {string} method
 * @property {Record<string, string>} headers
 * @property {Uint8Array} body
 * @property {'follow'} redirect
 * @property {AbortSignal} signal
 */

/**
 * Minimal fetch contract; the global `fetch` satisfies it and tests inject a fake.
 * @typedef {(url: string, init: UploadFetchInit) => Promise<{ ok?: boolean, status?: number }>} UploadFetch
 */

/**
 * Sanitized upload failure. `code`/`status` are copied from the wrapped
 * MCP/transport error when they are short and safe, so the caller can still
 * classify an auth or gateway failure.
 * @typedef {Error & { code?: string | number, status?: number }} UploadError
 */

/**
 * One uploaded attachment as reported back to the caller.
 * @typedef {object} UploadedAttachment
 * @property {string} name
 * @property {number} size
 * @property {string} [blockId]
 */

/**
 * One attachment that could not be uploaded, with a sanitized reason.
 * @typedef {object} FailedAttachment
 * @property {string} [name]
 * @property {string} error
 */

/**
 * Validated one-shot upload transaction. Never logged or returned.
 * @typedef {object} UploadTransaction
 * @property {'PUT' | 'POST'} method
 * @property {string} uploadUrl
 * @property {Record<string, string>} headers
 * @property {string} ossName
 * @property {number} size
 */

/**
 * Options for {@link uploadBytesToPage}.
 * @typedef {object} UploadBytesOptions
 * @property {UploadCallTool} callTool
 * @property {string} pageId
 * @property {string} filename
 * @property {string} contentType
 * @property {Uint8Array} bytes
 * @property {UploadFetch} [fetchImpl]
 * @property {AbortSignal} [signal]
 * @property {number} [timeoutMs]
 * @property {number} [maxBytes]
 * @property {(message: string) => void} [log]
 */

/**
 * Options for {@link uploadBlocksToPage}.
 * @typedef {object} UploadBlocksOptions
 * @property {readonly AttachmentBlock[]} blocks
 * @property {string} pageId
 * @property {AttachmentStoreLike} [attachments]
 * @property {UploadCallTool} callTool
 * @property {UploadFetch} [fetchImpl]
 * @property {AbortSignal} [signal]
 * @property {number} [timeoutMs]
 * @property {number} [maxBytes]
 * @property {ReadHostFile} [readHostFile]
 * @property {(message: string) => void} [log]
 */

/**
 * Outcome of one multi-attachment upload: successes and per-block failures.
 * @typedef {{ uploaded: UploadedAttachment[], failed: FailedAttachment[] }} UploadBatchResult
 */

/**
 * Extract the message text from any thrown value.
 * @param {unknown} error
 * @returns {string}
 */
function rawErrorMessage(error) {
  if (error instanceof Error) return error.message || error.name || '';
  if (typeof error === 'string') return error;
  if (error && typeof error === 'object') {
    const record = /** @type {{ message?: unknown }} */ (error);
    if (typeof record.message === 'string') return record.message;
  }
  if (error === undefined || error === null) return '';
  return String(error);
}

/**
 * Turn any thrown value into a short, single-line message that never carries a URL.
 *
 * Beyond bare `https?://` URLs, it redacts the JSON shapes a transaction dump
 * would use (`"upload_url"`, `"headers"`), `Bearer` tokens, and control
 * characters, then caps the result at 300 characters.
 * @param {unknown} error
 * @returns {string}
 */
export function sanitizeUploadError(error) {
  let text = rawErrorMessage(error)
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/giu, 'Bearer [redacted]')
    .replace(/("headers"\s*:\s*)\{[^{}]*\}/giu, '$1"[redacted]"')
    .replace(/(\bheaders\b\s*[:=]?\s*)\{[^{}]*\}/giu, '$1[redacted]')
    .replace(/("upload_url"\s*:\s*)"[^"]*"/giu, '$1"[redacted]"')
    .replace(/\b(upload_url)\s*[:=]\s*[^\s,;}]+/giu, '$1=[redacted]')
    .replace(/https?:\/\/[^\s"'<>]+/giu, '[redacted-url]')
    .replace(/[\u0000-\u001f\u007f]+/gu, ' ')
    .replace(/\s+/gu, ' ')
    .trim();
  if (text.length === 0) return 'upload failed';
  if (text.length > MAX_ERROR_CHARS) text = `${text.slice(0, MAX_ERROR_CHARS - 3)}...`;
  return text;
}

/**
 * Build an already-sanitized error and remember it so the outer catch can
 * rethrow it without wrapping it a second time.
 * @param {string} message
 * @param {string} [name]
 * @returns {UploadError}
 */
function uploadError(message, name) {
  const clean = sanitizeUploadError(message);
  const error = /** @type {UploadError} */ (new Error(clean.length > 0 ? clean : 'upload failed'));
  if (typeof name === 'string' && name.length > 0) error.name = name;
  safeErrors.add(error);
  return error;
}

/**
 * Preserve short, non-sensitive classification metadata from a wrapped error.
 * The raw message and cause are deliberately dropped.
 * @param {UploadError} target
 * @param {unknown} source
 * @returns {UploadError}
 */
function carrySafeMetadata(target, source) {
  if (!source || typeof source !== 'object') return target;
  const record = /** @type {Record<string, unknown>} */ (source);
  // Only codes that classifyFailure()/isAuthRequired() actually read are copied;
  // an arbitrary string code could otherwise smuggle a header value onto the error.
  if (typeof record.code === 'string' && SAFE_ERROR_CODES.has(record.code)) target.code = record.code;
  else if (typeof record.code === 'number' && Number.isFinite(record.code)) target.code = record.code;
  if (typeof record.status === 'number' && Number.isFinite(record.status)) target.status = record.status;
  return target;
}

/**
 * Wrap a logger so a throwing sink can never break an upload.
 * @param {((message: string) => void) | undefined} log
 * @returns {(message: string) => void}
 */
function safeLogger(log) {
  if (typeof log !== 'function') return () => {};
  return (message) => {
    try {
      log(message);
    } catch {
      // Diagnostics are best-effort; the upload result is the contract.
    }
  };
}

/**
 * @param {string} value
 * @returns {string}
 */
function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/**
 * Replace every occurrence of the known transaction secrets in one string.
 * @param {string} text
 * @param {readonly string[]} secrets - longest first.
 * @returns {string}
 */
function redactSecrets(text, secrets) {
  let result = text;
  for (const secret of secrets) {
    if (secret.length < 3) continue;
    result = result.replace(new RegExp(escapeRegExp(secret), 'giu'), '[redacted]');
  }
  return result;
}

/**
 * Every value that must never leave the module from one transaction: the full
 * upload URL (plus its host/path/query pieces), every header name and value.
 * @param {UploadTransaction} transaction
 * @returns {readonly string[]} unique secrets, longest first.
 */
function collectSecrets(transaction) {
  /** @type {string[]} */
  const values = [transaction.uploadUrl];
  try {
    const url = new URL(transaction.uploadUrl);
    values.push(url.origin, url.host, url.hostname, url.pathname, url.search, url.hash);
  } catch {
    // validateTransaction already proved the URL parses.
  }
  for (const [name, value] of Object.entries(transaction.headers)) {
    if (name.length >= 3) values.push(name);
    if (value.length >= 3) values.push(value);
  }
  return [...new Set(values)]
    .filter((value) => typeof value === 'string' && value.length >= 3)
    .sort((left, right) => right.length - left.length);
}

/**
 * Normalize a byte limit; invalid values fall back to {@link DEFAULT_UPLOAD_MAX_BYTES}.
 * @param {number | undefined} value
 * @returns {number}
 */
function normalizeMaxBytes(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.max(1, Math.floor(value));
  return DEFAULT_UPLOAD_MAX_BYTES;
}

/**
 * Normalize a transaction timeout; invalid values fall back to {@link DEFAULT_UPLOAD_TIMEOUT_MS}.
 * @param {number | undefined} value
 * @returns {number}
 */
function normalizeTimeoutMs(value) {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return Math.max(1, Math.floor(value));
  return DEFAULT_UPLOAD_TIMEOUT_MS;
}

/**
 * Coerce a byte-like value to a `Uint8Array` view without copying.
 * @param {unknown} value
 * @returns {Uint8Array | undefined}
 */
function toUint8Array(value) {
  if (value instanceof Uint8Array) {
    // Buffer (and other subclasses) become a plain Uint8Array view: same bytes,
    // no Node-specific prototype leaking into the returned/consumed values.
    return value.constructor === Uint8Array ? value : new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  }
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  if (ArrayBuffer.isView(value)) return new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
  return undefined;
}

/**
 * @param {readonly Uint8Array[]} chunks
 * @param {number} total
 * @returns {Uint8Array}
 */
function concatBytes(chunks, total) {
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Default filename extension for an image media type.
 * @param {string} mediaType
 * @returns {string}
 */
function imageDefaultName(mediaType) {
  const key = mediaType.trim().toLowerCase();
  const known = IMAGE_EXTENSIONS[/** @type {keyof typeof IMAGE_EXTENSIONS} */ (key)];
  if (known !== undefined) return `image.${known}`;
  const slash = key.indexOf('/');
  const subtype = slash >= 0 ? key.slice(slash + 1) : key;
  const cleaned = subtype.split('+')[0].replace(/[^a-z0-9]+/gu, '');
  return `image.${cleaned.length > 0 ? cleaned : 'bin'}`;
}

/**
 * Guess a MIME type from a filename extension.
 * @param {string} name
 * @returns {string}
 */
function guessContentType(name) {
  const leaf = name.slice(Math.max(name.lastIndexOf('/'), name.lastIndexOf('\\')) + 1);
  const dot = leaf.lastIndexOf('.');
  if (dot <= 0 || dot === leaf.length - 1) return 'application/octet-stream';
  const extension = leaf.slice(dot + 1).toLowerCase();
  return EXTENSION_CONTENT_TYPES[/** @type {keyof typeof EXTENSION_CONTENT_TYPES} */ (extension)] ?? 'application/octet-stream';
}

/**
 * @param {string} name
 * @param {number} actualBytes
 * @param {number} maxBytes
 * @returns {UploadError}
 */
function attachmentTooLarge(name, actualBytes, maxBytes) {
  return uploadError(`flowus: attachment ${JSON.stringify(name)} is too large (${actualBytes} bytes; limit ${maxBytes} bytes)`);
}

/**
 * @param {string} name
 * @returns {UploadError}
 */
function attachmentEmpty(name) {
  return uploadError(`flowus: attachment ${JSON.stringify(name)} is empty; FlowUs cannot upload a 0-byte file`);
}

/**
 * @param {string | undefined} name
 * @returns {UploadError}
 */
function readCancelled(name) {
  const label = typeof name === 'string' && name.length > 0 ? ` ${JSON.stringify(name)}` : '';
  return uploadError(`flowus: reading attachment${label} was cancelled`, 'AbortError');
}

/**
 * @param {AbortSignal | undefined} signal
 * @param {string} [name]
 */
function checkAborted(signal, name) {
  if (signal?.aborted) throw readCancelled(name);
}

/**
 * Whether an attachment-store failure means streamed file reads are unsupported.
 * @param {unknown} error
 * @returns {boolean}
 */
function isStreamUnsupportedError(error) {
  if (!error || typeof error !== 'object') return false;
  const record = /** @type {{ code?: unknown, message?: unknown }} */ (error);
  if (typeof record.code === 'string' && STREAM_UNSUPPORTED_CODES.has(record.code)) return true;
  const message = typeof record.message === 'string' ? record.message : '';
  return /cannot read verbatim files|not supported|unsupported|not implemented|unavailable/iu.test(message);
}

/**
 * @param {unknown} block
 * @returns {string | undefined} the display name a failed block should be reported under.
 */
function blockDisplayName(block) {
  if (!block || typeof block !== 'object') return undefined;
  const record = /** @type {{ type?: unknown, attachment?: unknown }} */ (block);
  const ref = record.attachment && typeof record.attachment === 'object' && !Array.isArray(record.attachment)
    ? /** @type {Record<string, unknown>} */ (record.attachment)
    : undefined;
  if (ref === undefined) return undefined;
  if (typeof ref.name === 'string' && ref.name.trim().length > 0) return ref.name;
  if (record.type === 'image' && typeof ref.mediaType === 'string' && ref.mediaType.trim().length > 0) {
    return imageDefaultName(ref.mediaType);
  }
  return undefined;
}

/**
 * Read one image attachment through `attachments.readImage`.
 * @param {AttachmentStoreLike} attachments
 * @param {unknown} block
 * @param {{ signal?: AbortSignal, maxBytes: number }} options
 * @returns {Promise<{ name: string, contentType: string, bytes: Uint8Array }>}
 */
async function readImageAttachment(attachments, block, options) {
  const { signal, maxBytes } = options;
  const record = block && typeof block === 'object' ? /** @type {{ attachment?: unknown }} */ (block) : {};
  const refRaw = record.attachment;
  if (!refRaw || typeof refRaw !== 'object' || Array.isArray(refRaw)) {
    throw uploadError('flowus: the image attachment is missing its reference');
  }
  const ref = /** @type {Record<string, unknown>} */ (refRaw);
  const mediaType = typeof ref.mediaType === 'string' ? ref.mediaType.trim() : '';
  if (mediaType.length === 0) throw uploadError('flowus: the image attachment is missing its media type');
  const name = typeof ref.name === 'string' && ref.name.trim().length > 0 ? ref.name : imageDefaultName(mediaType);
  const declaredBytes = typeof ref.bytes === 'number' && Number.isFinite(ref.bytes) ? ref.bytes : undefined;
  if (declaredBytes !== undefined && declaredBytes > maxBytes) throw attachmentTooLarge(name, declaredBytes, maxBytes);
  if (typeof attachments.readImage !== 'function') {
    throw uploadError('flowus: attachment storage does not support reading images');
  }
  checkAborted(signal, name);
  let stored;
  try {
    stored = await attachments.readImage(/** @type {ImageAttachmentLike} */ (ref), signal);
  } catch (error) {
    if (signal?.aborted) throw readCancelled(name);
    throw uploadError(`flowus: could not read image attachment ${JSON.stringify(name)}: ${sanitizeUploadError(error)}`);
  }
  checkAborted(signal, name);
  const storedRecord = stored && typeof stored === 'object' ? /** @type {{ data?: unknown }} */ (stored) : {};
  const bytes = toUint8Array(storedRecord.data);
  if (bytes === undefined) throw uploadError(`flowus: the image reader for ${JSON.stringify(name)} did not return bytes`);
  if (bytes.byteLength === 0) throw attachmentEmpty(name);
  if (bytes.byteLength > maxBytes) throw attachmentTooLarge(name, bytes.byteLength, maxBytes);
  return { name, contentType: mediaType, bytes };
}

/**
 * Read a file through `readFileStream`, collecting bounded chunks.
 * @param {AttachmentStoreLike} attachments
 * @param {FileAttachmentLike} ref
 * @param {{ signal?: AbortSignal, maxBytes: number, name: string }} options
 * @returns {Promise<Uint8Array | undefined>} `undefined` when the store cannot stream reads.
 */
async function readFileStreamBytes(attachments, ref, options) {
  const { signal, maxBytes, name } = options;
  let iterable;
  try {
    iterable = attachments.readFileStream?.call(attachments, ref, signal);
    // The real service returns an AsyncIterable directly, but tolerate a
    // promise-returning implementation as well so a rejection is not orphaned.
    if (iterable && typeof (/** @type {any} */ (iterable)).then === 'function') iterable = await iterable;
  } catch (error) {
    if (signal?.aborted) throw readCancelled(name);
    if (isStreamUnsupportedError(error)) return undefined;
    throw uploadError(`flowus: could not read file attachment ${JSON.stringify(name)}: ${sanitizeUploadError(error)}`);
  }
  if (iterable === undefined || iterable === null) return undefined;
  const candidate = /** @type {any} */ (iterable);
  const iterableLike = typeof candidate === 'object'
    && (typeof candidate[Symbol.asyncIterator] === 'function' || typeof candidate[Symbol.iterator] === 'function');
  if (!iterableLike) return undefined;
  /** @type {Uint8Array[]} */
  const chunks = [];
  let total = 0;
  try {
    for await (const chunk of iterable) {
      checkAborted(signal, name);
      const data = toUint8Array(chunk);
      if (data === undefined) throw uploadError(`flowus: the file reader for ${JSON.stringify(name)} returned a non-byte chunk`);
      total += data.byteLength;
      if (total > maxBytes) throw attachmentTooLarge(name, total, maxBytes);
      chunks.push(data);
    }
  } catch (error) {
    if (signal?.aborted) throw readCancelled(name);
    if (safeErrors.has(error)) throw error;
    if (isStreamUnsupportedError(error)) return undefined;
    throw uploadError(`flowus: could not read file attachment ${JSON.stringify(name)}: ${sanitizeUploadError(error)}`);
  }
  return concatBytes(chunks, total);
}

/**
 * Ask the host store where a verbatim file lives, if it is host-file-backed.
 * @param {AttachmentStoreLike} attachments
 * @param {FileAttachmentLike} ref
 * @param {string} name
 * @returns {string | undefined}
 */
function resolveHostPath(attachments, ref, name) {
  const locate = attachments.fileHostPath;
  if (typeof locate !== 'function') return undefined;
  let hostPath;
  try {
    hostPath = locate.call(attachments, ref);
  } catch {
    throw uploadError(`flowus: could not locate file attachment ${JSON.stringify(name)} on this host`);
  }
  return typeof hostPath === 'string' && hostPath.length > 0 ? hostPath : undefined;
}

/**
 * Read one host-backed file, either through the injected reader or `fs/promises`.
 * The default path checks the size before loading so an oversized object is not
 * pulled into memory first.
 * @param {string} hostPath
 * @param {{ signal?: AbortSignal, maxBytes: number, name: string, readHostFile?: ReadHostFile }} options
 * @returns {Promise<Uint8Array>}
 */
async function readHostPathBytes(hostPath, options) {
  const { signal, maxBytes, name, readHostFile } = options;
  if (typeof readHostFile === 'function') {
    let raw;
    try {
      raw = await readHostFile(hostPath, { signal, maxBytes });
    } catch {
      if (signal?.aborted) throw readCancelled(name);
      throw uploadError(`flowus: could not read file attachment ${JSON.stringify(name)} from host storage`);
    }
    checkAborted(signal, name);
    const bytes = toUint8Array(raw);
    if (bytes === undefined) throw uploadError(`flowus: the host file reader for ${JSON.stringify(name)} did not return bytes`);
    if (bytes.byteLength > maxBytes) throw attachmentTooLarge(name, bytes.byteLength, maxBytes);
    return bytes;
  }
  let raw;
  try {
    let size;
    try {
      const info = await statFromDisk(hostPath);
      size = typeof info.size === 'number' ? info.size : undefined;
    } catch {
      if (signal?.aborted) throw readCancelled(name);
      throw uploadError(`flowus: could not read file attachment ${JSON.stringify(name)} from host storage`);
    }
    if (size !== undefined && size > maxBytes) throw attachmentTooLarge(name, size, maxBytes);
    checkAborted(signal, name);
    raw = await readFileFromDisk(hostPath, signal ? { signal } : undefined);
    checkAborted(signal, name);
  } catch (error) {
    if (signal?.aborted) throw readCancelled(name);
    if (safeErrors.has(error)) throw error;
    throw uploadError(`flowus: could not read file attachment ${JSON.stringify(name)} from host storage`);
  }
  const bytes = toUint8Array(raw);
  if (bytes === undefined) throw uploadError(`flowus: could not read file attachment ${JSON.stringify(name)} from host storage`);
  if (bytes.byteLength > maxBytes) throw attachmentTooLarge(name, bytes.byteLength, maxBytes);
  return bytes;
}

/**
 * Read one file attachment: streamed first, then the host file path fallback.
 * @param {AttachmentStoreLike} attachments
 * @param {unknown} block
 * @param {{ signal?: AbortSignal, maxBytes: number, readHostFile?: ReadHostFile }} options
 * @returns {Promise<{ name: string, contentType: string, bytes: Uint8Array }>}
 */
async function readFileAttachment(attachments, block, options) {
  const { signal, maxBytes, readHostFile } = options;
  const record = block && typeof block === 'object' ? /** @type {{ attachment?: unknown }} */ (block) : {};
  const refRaw = record.attachment;
  if (!refRaw || typeof refRaw !== 'object' || Array.isArray(refRaw)) {
    throw uploadError('flowus: the file attachment is missing its reference');
  }
  const ref = /** @type {Record<string, unknown>} */ (refRaw);
  if (typeof ref.name !== 'string' || ref.name.trim().length === 0) {
    throw uploadError('flowus: the file attachment is missing its filename');
  }
  const name = ref.name;
  const declaredBytes = typeof ref.bytes === 'number' && Number.isFinite(ref.bytes) ? ref.bytes : undefined;
  if (declaredBytes !== undefined && declaredBytes > maxBytes) throw attachmentTooLarge(name, declaredBytes, maxBytes);
  checkAborted(signal, name);
  const streamAvailable = typeof attachments.readFileStream === 'function';
  const hostPathAvailable = typeof attachments.fileHostPath === 'function';
  if (!streamAvailable && !hostPathAvailable) {
    throw uploadError('flowus: attachment storage does not support reading files');
  }
  if (streamAvailable) {
    const streamed = await readFileStreamBytes(attachments, /** @type {FileAttachmentLike} */ (ref), { signal, maxBytes, name });
    if (streamed !== undefined) {
      if (streamed.byteLength === 0) throw attachmentEmpty(name);
      return { name, contentType: guessContentType(name), bytes: streamed };
    }
  }
  if (!hostPathAvailable) {
    throw uploadError(`flowus: file attachment ${JSON.stringify(name)} cannot be read because this host does not support file streaming or host paths`);
  }
  const hostPath = resolveHostPath(attachments, /** @type {FileAttachmentLike} */ (ref), name);
  if (hostPath === undefined) {
    throw uploadError(`flowus: file attachment ${JSON.stringify(name)} cannot be read on this host because no host path is available`);
  }
  const bytes = await readHostPathBytes(hostPath, { signal, maxBytes, name, readHostFile });
  if (bytes.byteLength === 0) throw attachmentEmpty(name);
  return { name, contentType: guessContentType(name), bytes };
}

/**
 * Read the bytes and metadata for one DSH attachment block.
 *
 * Images come from `attachments.readImage` (media type taken from the
 * reference, filename from the reference or `image.<ext>`). Files are
 * pre-checked against `maxBytes`, then read through `readFileStream` while
 * aborting if the running total exceeds `maxBytes`. When streamed reads are
 * unsupported, the host path fallback reads the file through `readHostFile`
 * or `fs.readFile`. All failures are sanitized errors; a missing attachment
 * service, an unsupported block, an empty file, or an oversized file fails
 * before any FlowUs call is made.
 *
 * @param {AttachmentStoreLike | undefined | null} attachments - the host `ctx.attachments` service.
 * @param {AttachmentBlock} block - an `ImageBlock` or `FileBlock`.
 * @param {{ signal?: AbortSignal, maxBytes?: number, readHostFile?: ReadHostFile }} [options]
 * @returns {Promise<{ name: string, contentType: string, bytes: Uint8Array }>}
 */
export async function readAttachmentBytes(attachments, block, options = {}) {
  const maxBytes = normalizeMaxBytes(options.maxBytes);
  const signal = options.signal;
  if (!attachments || typeof attachments !== 'object') {
    throw uploadError('flowus: attachment storage is unavailable for this upload');
  }
  if (!block || typeof block !== 'object') {
    throw uploadError('flowus: unsupported attachment block; only image and file blocks can be uploaded');
  }
  const type = /** @type {{ type?: unknown }} */ (block).type;
  if (type === 'image') return readImageAttachment(attachments, block, { signal, maxBytes });
  if (type === 'file') return readFileAttachment(attachments, block, { signal, maxBytes, readHostFile: options.readHostFile });
  const label = typeof type === 'string' && type.length > 0 ? ` ${JSON.stringify(type)}` : '';
  throw uploadError(`flowus: unsupported attachment block type${label}; only image and file blocks can be uploaded`);
}

/**
 * Parse JSON out of a tool's text projection: whole text, a fenced code block,
 * or the outermost `{...}` span.
 * @param {string} text
 * @returns {Record<string, unknown> | undefined}
 */
function parseJsonFromText(text) {
  if (typeof text !== 'string') return undefined;
  const trimmed = text.trim();
  if (trimmed.length === 0) return undefined;
  /** @type {string[]} */
  const attempts = [trimmed];
  const fenced = /^```(?:json)?\s*([\s\S]*?)```/iu.exec(trimmed);
  if (fenced !== null) attempts.push(fenced[1].trim());
  const start = trimmed.indexOf('{');
  const end = trimmed.lastIndexOf('}');
  if (start >= 0 && end > start) attempts.push(trimmed.slice(start, end + 1));
  for (const attempt of attempts) {
    try {
      const parsed = JSON.parse(attempt);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return /** @type {Record<string, unknown>} */ (parsed);
    } catch {
      // Try the next candidate shape.
    }
  }
  return undefined;
}

/** Fields that identify an object as an upload transaction candidate. */
const TRANSACTION_FIELDS = ['method', 'upload_url', 'headers', 'oss_name', 'size'];

/**
 * @param {Record<string, unknown>} candidate
 * @returns {boolean}
 */
function hasTransactionFields(candidate) {
  return TRANSACTION_FIELDS.some((field) => Object.prototype.hasOwnProperty.call(candidate, field));
}

/**
 * Validate a parsed transaction without ever echoing its URL or headers.
 * @param {Record<string, unknown>} candidate
 * @param {number} bytesLength
 * @returns {UploadTransaction}
 */
function validateTransaction(candidate, bytesLength) {
  if (typeof candidate.method !== 'string' || !/^(?:PUT|POST)$/iu.test(candidate.method.trim())) {
    throw uploadError('flowus: the upload transaction has an unsupported HTTP method');
  }
  const method = /** @type {'PUT' | 'POST'} */ (candidate.method.trim().toUpperCase());
  const uploadUrl = candidate.upload_url;
  if (typeof uploadUrl !== 'string' || uploadUrl.trim().length === 0) {
    throw uploadError('flowus: the upload transaction is missing upload_url');
  }
  let parsedUrl;
  try {
    parsedUrl = new URL(uploadUrl);
  } catch {
    throw uploadError('flowus: the upload transaction has an invalid upload_url');
  }
  if (parsedUrl.protocol !== 'https:' && parsedUrl.protocol !== 'http:') {
    throw uploadError('flowus: the upload transaction upload_url must be an http(s) URL');
  }
  const headersRaw = candidate.headers;
  if (!headersRaw || typeof headersRaw !== 'object' || Array.isArray(headersRaw)) {
    throw uploadError('flowus: the upload transaction has invalid headers');
  }
  /** @type {Array<[string, string]>} */
  const entries = [];
  for (const [key, value] of Object.entries(headersRaw)) {
    if (typeof key !== 'string' || key.trim().length === 0 || typeof value !== 'string') {
      throw uploadError('flowus: the upload transaction has invalid headers');
    }
    entries.push([key, value]);
  }
  const ossName = candidate.oss_name;
  if (typeof ossName !== 'string' || ossName.trim().length === 0) {
    throw uploadError('flowus: the upload transaction is missing oss_name');
  }
  const size = candidate.size;
  if (typeof size !== 'number' || !Number.isFinite(size) || size <= 0) {
    throw uploadError('flowus: the upload transaction has an invalid size');
  }
  if (size !== bytesLength) {
    throw uploadError(`flowus: the upload transaction declared ${size} bytes but the file is ${bytesLength} bytes; refusing to upload`);
  }
  return {
    method,
    uploadUrl,
    headers: Object.fromEntries(entries),
    ossName,
    size,
  };
}

/**
 * Read the transaction from `structuredContent` (or, when that is absent or
 * not transaction-shaped, the tool's JSON text projection) and validate it.
 * @param {ToolCallResult} value
 * @param {number} bytesLength
 * @returns {UploadTransaction}
 */
function parseUploadTransaction(value, bytesLength) {
  /** @type {Record<string, unknown>[]} */
  const candidates = [];
  const structured = value.structuredContent;
  if (structured !== undefined && structured !== null) {
    if (typeof structured === 'string') {
      const parsed = parseJsonFromText(structured);
      if (parsed !== undefined) candidates.push(parsed);
    } else if (typeof structured === 'object' && !Array.isArray(structured)) {
      candidates.push(/** @type {Record<string, unknown>} */ (structured));
    }
  }
  const fromText = parseJsonFromText(typeof value.text === 'string' ? value.text : '');
  if (fromText !== undefined) candidates.push(fromText);
  for (const candidate of candidates) {
    if (hasTransactionFields(candidate)) return validateTransaction(candidate, bytesLength);
  }
  throw uploadError(`flowus: ${CREATE_UPLOAD_TOOL} returned no upload transaction`);
}

/**
 * Extract the appended block id from `structuredContent.results[0].id` or the
 * text JSON fallback. A missing id is not an error: the file is still appended.
 * @param {unknown} structuredContent
 * @param {unknown} text
 * @returns {string | undefined}
 */
function extractBlockId(structuredContent, text) {
  /** @type {unknown[]} */
  const candidates = [];
  if (structuredContent !== undefined && structuredContent !== null) {
    if (typeof structuredContent === 'string') {
      const parsed = parseJsonFromText(structuredContent);
      if (parsed !== undefined) candidates.push(parsed);
    } else {
      candidates.push(structuredContent);
    }
  }
  if (typeof text === 'string' && text.length > 0) {
    const parsed = parseJsonFromText(text);
    if (parsed !== undefined) candidates.push(parsed);
  }
  for (const candidate of candidates) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    const results = /** @type {{ results?: unknown }} */ (candidate).results;
    if (!Array.isArray(results) || results.length === 0) continue;
    const first = results[0];
    if (!first || typeof first !== 'object' || Array.isArray(first)) continue;
    const id = /** @type {{ id?: unknown }} */ (first).id;
    if (typeof id === 'string' && id.trim().length > 0) return id;
  }
  return undefined;
}

/**
 * Race a promise against an abort signal so a non-cooperative tool or fetch
 * fake cannot outlive the upload's timeout.
 * @template T
 * @param {Promise<T>} promise
 * @param {AbortSignal} signal
 * @returns {Promise<T>}
 */
function awaitWithAbort(promise, signal) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const finish = (/** @type {(value: any) => void} */ callback, /** @type {any} */ value) => {
      if (settled) return;
      settled = true;
      signal.removeEventListener('abort', onAbort);
      callback(value);
    };
    const onAbort = () => {
      const reason = signal.reason;
      finish(reject, reason instanceof Error ? reason : uploadError('flowus: the upload was aborted', 'AbortError'));
    };
    if (signal.aborted) onAbort();
    else signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => finish(resolve, value),
      (error) => finish(reject, error),
    );
  });
}

/**
 * @param {AbortSignal} signal
 */
function ensureNotAborted(signal) {
  if (!signal.aborted) return;
  const reason = signal.reason;
  if (reason instanceof Error) throw reason;
  throw uploadError('flowus: the upload was aborted', 'AbortError');
}

/**
 * Call one upload-transaction tool and require `isError` to be false.
 * The raw error text is never echoed; only the sanitized, secret-redacted
 * description is kept.
 * @param {UploadCallTool} callTool
 * @param {string} rawName
 * @param {Record<string, unknown>} args
 * @param {AbortSignal} signal
 * @param {readonly string[]} secrets
 * @returns {Promise<ToolCallResult>}
 */
async function callUploadTool(callTool, rawName, args, signal, secrets) {
  let value;
  try {
    value = await awaitWithAbort(Promise.resolve().then(() => callTool(rawName, args, { signal })), signal);
  } catch (error) {
    const failure = uploadError(`flowus: ${rawName} failed: ${redactSecrets(sanitizeUploadError(error), secrets)}`);
    throw carrySafeMetadata(failure, error);
  }
  if (!value || typeof value !== 'object') {
    throw uploadError(`flowus: ${rawName} returned no result`);
  }
  if (value.isError === true) {
    const detail = redactSecrets(sanitizeUploadError(typeof value.text === 'string' ? value.text : ''), secrets);
    throw uploadError(
      detail.length > 0 ? `flowus: ${rawName} reported an error: ${detail}` : `flowus: ${rawName} reported an error`,
    );
  }
  return value;
}

/**
 * Upload one in-memory attachment to a FlowUs page.
 *
 * Runs the complete one-shot transaction: `flowus_create_file_upload`, the
 * storage PUT/POST with the returned method/headers/bytes, then
 * `flowus_append_hosted_file` with the *same* `oss_name` and `size`. The
 * transaction credentials stay in this closure: they are never logged,
 * returned, or included in an error. The timeout covers the whole transaction
 * and is combined with the caller's signal; on cancellation or timeout the
 * promise rejects with a sanitized `AbortError` / `TimeoutError`.
 *
 * @param {UploadBytesOptions} options
 * @returns {Promise<UploadedAttachment>}
 */
export async function uploadBytesToPage(options) {
  if (!options || typeof options !== 'object') throw uploadError('flowus: upload requires an options object');
  const { callTool, pageId, filename, contentType, bytes: rawBytes, fetchImpl, signal: callerSignal, log } = options;
  if (typeof callTool !== 'function') throw uploadError('flowus: upload requires a connected FlowUs session');
  if (typeof pageId !== 'string' || pageId.trim().length === 0) throw uploadError('flowus: upload requires a target page id');
  if (typeof filename !== 'string' || filename.trim().length === 0) throw uploadError('flowus: upload requires a filename');
  if (typeof contentType !== 'string' || contentType.trim().length === 0) throw uploadError('flowus: upload requires a content type');
  const bytes = toUint8Array(rawBytes);
  if (bytes === undefined) throw uploadError('flowus: upload bytes must be a Uint8Array');
  if (bytes.byteLength === 0) throw uploadError('flowus: refusing to upload an empty file');
  const maxBytes = normalizeMaxBytes(options.maxBytes);
  if (bytes.byteLength > maxBytes) {
    throw uploadError(`flowus: attachment ${JSON.stringify(filename)} is too large (${bytes.byteLength} bytes; limit ${maxBytes} bytes)`);
  }
  const doFetch = fetchImpl ?? globalThis.fetch;
  if (typeof doFetch !== 'function') throw uploadError('flowus: no fetch implementation is available for uploading');
  const timeoutMs = normalizeTimeoutMs(options.timeoutMs);
  const emit = safeLogger(log);
  const label = JSON.stringify(filename);
  if (callerSignal?.aborted) throw uploadError(`flowus: uploading ${label} was cancelled`, 'AbortError');

  const controller = new AbortController();
  let timedOut = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  const onCallerAbort = () => {
    controller.abort(callerSignal?.reason);
  };
  if (callerSignal) callerSignal.addEventListener('abort', onCallerAbort, { once: true });
  timer = setTimeout(() => {
    timedOut = true;
    controller.abort(uploadError('flowus: upload timed out', 'TimeoutError'));
  }, timeoutMs);
  const uploadSignal = controller.signal;

  /** @type {readonly string[]} */
  let secrets = [];
  emit(`flowus: uploading ${label} (${bytes.byteLength} bytes) to page ${JSON.stringify(pageId)}`);

  try {
    ensureNotAborted(uploadSignal);
    const createValue = await callUploadTool(callTool, CREATE_UPLOAD_TOOL, {
      filename,
      content_type: contentType,
      content_length: bytes.byteLength,
      parent_page_id: pageId,
    }, uploadSignal, secrets);
    const transaction = parseUploadTransaction(createValue, bytes.byteLength);
    secrets = collectSecrets(transaction);

    ensureNotAborted(uploadSignal);
    /** @type {{ ok?: boolean, status?: number } | undefined} */
    let response;
    try {
      response = await awaitWithAbort(Promise.resolve().then(() => /** @type {UploadFetch} */ (doFetch)(transaction.uploadUrl, {
        method: transaction.method,
        headers: { ...transaction.headers },
        body: bytes,
        redirect: 'follow',
        signal: uploadSignal,
      })), uploadSignal);
    } catch (error) {
      const failure = uploadError(`flowus: the upload request failed: ${redactSecrets(sanitizeUploadError(error), secrets)}`);
      throw carrySafeMetadata(failure, error);
    }
    const status = typeof response?.status === 'number' ? response.status : undefined;
    const accepted = status !== undefined ? status >= 200 && status < 300 : response?.ok === true;
    if (!accepted) {
      throw uploadError(
        status !== undefined
          ? `flowus: the upload was rejected by storage (HTTP ${status})`
          : 'flowus: the upload was rejected by storage',
      );
    }

    ensureNotAborted(uploadSignal);
    const appendValue = await callUploadTool(callTool, APPEND_HOSTED_FILE_TOOL, {
      block_id: pageId,
      oss_name: transaction.ossName,
      size: transaction.size,
    }, uploadSignal, secrets);
    const blockId = extractBlockId(appendValue.structuredContent, appendValue.text);
    /** @type {UploadedAttachment} */
    const result = { name: filename, size: bytes.byteLength };
    if (blockId !== undefined) result.blockId = blockId;
    emit(`flowus: uploaded ${label} (${bytes.byteLength} bytes)${blockId === undefined ? '' : ` as block ${blockId}`}`);
    return result;
  } catch (error) {
    if (timedOut) {
      const failure = uploadError(`flowus: uploading ${label} timed out after ${timeoutMs} ms`, 'TimeoutError');
      emit(`flowus: upload failed for ${label}: ${failure.message}`);
      throw failure;
    }
    if (callerSignal?.aborted) {
      const failure = uploadError(`flowus: uploading ${label} was cancelled`, 'AbortError');
      emit(`flowus: upload failed for ${label}: ${failure.message}`);
      throw failure;
    }
    if (safeErrors.has(error)) {
      const safe = /** @type {UploadError} */ (error);
      emit(`flowus: upload failed for ${label}: ${safe.message}`);
      throw safe;
    }
    const failure = carrySafeMetadata(
      uploadError(`flowus: uploading ${label} failed: ${redactSecrets(sanitizeUploadError(error), secrets)}`),
      error,
    );
    emit(`flowus: upload failed for ${label}: ${failure.message}`);
    throw failure;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
    if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);
  }
}

/**
 * Upload every attachment block to one FlowUs page, sequentially.
 *
 * Each block is read and uploaded in its own try/catch: a failed block is
 * recorded in `failed` (with a sanitized error string) and the batch continues
 * with the next one. Failed blocks are never retried. Caller cancellation is
 * the exception — it stops the batch and rejects with a sanitized
 * `AbortError`. A per-block transaction timeout is reported as that block's
 * failure, so later blocks still get their own timeout budget.
 *
 * `timeoutMs` applies to each block's upload transaction
 * (create -> PUT/POST -> append); attachment reads are bounded by `maxBytes`
 * and the caller's signal.
 *
 * @param {UploadBlocksOptions} options
 * @returns {Promise<UploadBatchResult>}
 */
export async function uploadBlocksToPage(options) {
  if (!options || typeof options !== 'object') throw uploadError('flowus: upload requires an options object');
  const { blocks, pageId, attachments, callTool, fetchImpl, signal, log, readHostFile } = options;
  if (!Array.isArray(blocks)) throw uploadError('flowus: uploadBlocksToPage requires an array of attachment blocks');
  if (typeof pageId !== 'string' || pageId.trim().length === 0) throw uploadError('flowus: upload requires a target page id');
  if (typeof callTool !== 'function') throw uploadError('flowus: upload requires a connected FlowUs session');
  const maxBytes = normalizeMaxBytes(options.maxBytes);
  const emit = safeLogger(log);
  /** @type {UploadedAttachment[]} */
  const uploaded = [];
  /** @type {FailedAttachment[]} */
  const failed = [];
  if (signal?.aborted) throw uploadError('flowus: upload was cancelled', 'AbortError');

  for (const block of blocks) {
    if (signal?.aborted) throw uploadError('flowus: upload was cancelled', 'AbortError');
    const displayName = blockDisplayName(block);
    /** @type {{ name: string, contentType: string, bytes: Uint8Array } | undefined} */
    let attachment;
    try {
      attachment = await readAttachmentBytes(attachments, block, { signal, maxBytes, readHostFile });
    } catch (error) {
      if (signal?.aborted) throw uploadError('flowus: upload was cancelled', 'AbortError');
      const message = sanitizeUploadError(error);
      emit(`flowus: skipping ${JSON.stringify(displayName ?? 'attachment')}: ${message}`);
      failed.push({ ...(displayName === undefined ? {} : { name: displayName }), error: message });
      continue;
    }
    if (signal?.aborted) throw uploadError('flowus: upload was cancelled', 'AbortError');
    try {
      const result = await uploadBytesToPage({
        callTool,
        pageId,
        filename: attachment.name,
        contentType: attachment.contentType,
        bytes: attachment.bytes,
        fetchImpl,
        signal,
        timeoutMs: options.timeoutMs,
        maxBytes,
        log,
      });
      uploaded.push(result);
    } catch (error) {
      if (signal?.aborted) throw uploadError('flowus: upload was cancelled', 'AbortError');
      failed.push({ ...(displayName === undefined ? {} : { name: displayName }), error: sanitizeUploadError(error) });
    }
  }
  return { uploaded, failed };
}
