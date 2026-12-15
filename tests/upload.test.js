/**
 * Offline tests for the FlowUs upload engine: transaction ordering, one-shot
 * credential handling, sanitization, byte limits, cancellation, and partial
 * batch failures. No network or DSH runtime is required.
 */

import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  DEFAULT_UPLOAD_MAX_BYTES,
  DEFAULT_UPLOAD_TIMEOUT_MS,
  readAttachmentBytes,
  sanitizeUploadError,
  uploadBlocksToPage,
  uploadBytesToPage,
} from '../lib/upload.js';

const PAGE_ID = '11111111-1111-4111-8111-111111111111';
const BLOCK_ID = '22222222-2222-4222-8222-222222222222';
const OSS_NAME = 'oss/workspace/roadmap.pdf';
const SECRET_UPLOAD_URL = 'https://cos.example.com/upload/secret-object?signature=do-not-leak';
const SECRET_HEADERS = Object.freeze({
  'Content-Type': 'application/pdf',
  'x-cos-callback': 'base64-callback-secret',
  'x-cos-security-token': 'security-token-secret',
});
const TRANSACTION_SECRETS = Object.freeze([
  SECRET_UPLOAD_URL,
  'cos.example.com',
  'secret-object',
  'do-not-leak',
  'base64-callback-secret',
  'security-token-secret',
  'x-cos-callback',
  'x-cos-security-token',
  'Content-Type',
  'application/pdf',
]);

const encoder = new TextEncoder();

/** @param {number} size @param {Record<string, unknown>} [overrides] */
function transactionFor(size, overrides = {}) {
  return {
    method: 'PUT',
    upload_url: SECRET_UPLOAD_URL,
    headers: { ...SECRET_HEADERS },
    oss_name: OSS_NAME,
    size,
    ...overrides,
  };
}

/** @param {unknown} structuredContent @param {Record<string, unknown>} [extra] */
function toolResult(structuredContent, extra = {}) {
  return { text: '', blocks: [], structuredContent, isError: false, ...extra };
}

/** @param {string} text @param {Record<string, unknown>} [extra] */
function textToolResult(text, extra = {}) {
  return { text, blocks: [{ type: 'text', text }], isError: false, ...extra };
}

/** @param {{ create?: unknown, append?: unknown }} responses */
function createCallTool(responses) {
  const calls = [];
  const callTool = async (rawName, args, options) => {
    calls.push({ rawName, args, options });
    if (rawName === 'flowus_create_file_upload') {
      return typeof responses.create === 'function' ? responses.create(args, options) : responses.create;
    }
    if (rawName === 'flowus_append_hosted_file') {
      return typeof responses.append === 'function' ? responses.append(args, options) : responses.append;
    }
    throw new Error('unexpected tool ' + rawName);
  };
  return { callTool, calls };
}

/** @param {(url: string, init: any, index: number) => unknown} [handler] */
function recordingFetch(handler = () => ({ ok: true, status: 200 })) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return handler(url, init, calls.length - 1);
  };
  return { fetchImpl, calls };
}

/** @param {string} text @param {readonly string[]} [secrets] */
function assertNoSecrets(text, secrets = TRANSACTION_SECRETS) {
  for (const secret of secrets) {
    assert.ok(!text.includes(secret), 'leaked ' + JSON.stringify(secret) + ' in: ' + text);
  }
}

/** @param {Promise<unknown>} promise */
async function rejectionOf(promise) {
  try {
    await promise;
  } catch (error) {
    return /** @type {any} */ (error);
  }
  assert.fail('expected the promise to reject');
}

// ---------------------------------------------------------------------------
// readAttachmentBytes
// ---------------------------------------------------------------------------

test('upload constants match the FlowUs hosted-file limits', () => {
  assert.equal(DEFAULT_UPLOAD_MAX_BYTES, 20 * 1024 * 1024);
  assert.equal(DEFAULT_UPLOAD_TIMEOUT_MS, 120_000);
});

test('sanitizeUploadError strips URLs and header dumps, flattens whitespace, and caps length', () => {
  const withSecrets = sanitizeUploadError(
    new Error('PUT ' + SECRET_UPLOAD_URL + ' failed with headers ' + JSON.stringify(SECRET_HEADERS)),
  );
  assert.ok(!withSecrets.includes('https://'), 'the URL is stripped');
  assert.ok(!withSecrets.includes('secret-object'), 'the URL path is stripped');
  assert.ok(!withSecrets.includes('base64-callback-secret'), 'header values are redacted');
  assert.ok(!withSecrets.includes('x-cos-callback'), 'header names are redacted');
  assert.ok(!withSecrets.includes('Content-Type'), 'the whole header dump is redacted');
  assert.match(withSecrets, /redacted/u);

  const bearer = sanitizeUploadError(new Error('Authorization: Bearer abc.def.ghi'));
  assert.ok(!bearer.includes('abc.def.ghi'));

  const long = sanitizeUploadError(new Error('prefix ' + 'x'.repeat(1_000)));
  assert.equal(long.length, 300);
  assert.ok(long.endsWith('...'));

  const multiline = sanitizeUploadError('line one\nline two\t\tend');
  assert.equal(multiline, 'line one line two end');

  assert.equal(sanitizeUploadError(undefined), 'upload failed');
  assert.equal(sanitizeUploadError({ message: 'plain object message' }), 'plain object message');
});

test('readAttachmentBytes reads an image and derives its default name and content type', async () => {
  const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ref = { attachmentId: 'sha256:img', mediaType: 'image/png', bytes: imageBytes.byteLength, width: 2, height: 2 };
  const seen = [];
  const attachments = {
    readImage: async (requested, signal) => {
      seen.push({ requested, signal });
      return { ref: requested, data: imageBytes };
    },
    readFileStream: async function* () {
      throw new Error('stream must not be used for images');
    },
    fileHostPath: () => {
      throw new Error('host paths must not be used for images');
    },
  };
  const controller = new AbortController();
  const result = await readAttachmentBytes(
    attachments,
    { type: 'image', attachment: ref },
    { maxBytes: 1024, signal: controller.signal },
  );
  assert.equal(result.name, 'image.png');
  assert.equal(result.contentType, 'image/png');
  assert.equal(result.bytes, imageBytes);
  assert.equal(seen.length, 1);
  assert.deepEqual(seen[0].requested, ref);
  assert.equal(seen[0].signal, controller.signal);

  const named = await readAttachmentBytes(attachments, { type: 'image', attachment: { ...ref, name: 'diagram.png' } });
  assert.equal(named.name, 'diagram.png');
  assert.equal(named.contentType, 'image/png');
});

test('readAttachmentBytes reads a file from readFileStream chunks and guesses its content type', async () => {
  const fileBytes = new Uint8Array([1, 2, 3, 4, 5, 6]);
  const ref = { attachmentId: 'sha256:file', name: 'notes.md', bytes: fileBytes.byteLength };
  const seen = [];
  const attachments = {
    readFileStream: async function* (requested, signal) {
      seen.push({ requested, signal });
      yield fileBytes.subarray(0, 2);
      yield fileBytes.subarray(2, 5);
      yield fileBytes.subarray(5);
    },
    fileHostPath: () => {
      throw new Error('the stream should be preferred');
    },
  };
  const controller = new AbortController();
  const result = await readAttachmentBytes(
    attachments,
    { type: 'file', attachment: ref },
    { maxBytes: 64, signal: controller.signal },
  );
  assert.equal(result.name, 'notes.md');
  assert.equal(result.contentType, 'text/markdown');
  assert.deepEqual(result.bytes, fileBytes);
  assert.equal(seen.length, 1);
  assert.equal(seen[0].requested, ref);
  assert.equal(seen[0].signal, controller.signal);

  const unknown = await readAttachmentBytes(
    { readFileStream: async function* () { yield fileBytes; } },
    { type: 'file', attachment: { ...ref, name: 'archive.unknown-ext' } },
  );
  assert.equal(unknown.contentType, 'application/octet-stream');
});

test('readAttachmentBytes falls back to fileHostPath and readHostFile when streaming is unsupported', async () => {
  const fileBytes = encoder.encode('fallback bytes');
  const ref = { attachmentId: 'sha256:file', name: 'photo.jpeg', bytes: fileBytes.byteLength };
  const unsupported = Object.assign(new Error('The mounted attachment provider cannot read verbatim files.'), {
    code: 'ATTACHMENT_FILES_UNSUPPORTED',
  });
  const hostReads = [];
  const controller = new AbortController();
  const attachments = {
    readFileStream: async function* () {
      throw unsupported;
    },
    fileHostPath: (requested) => {
      assert.deepEqual(requested, ref);
      return 'C:/attachments/photo.jpeg';
    },
  };
  const result = await readAttachmentBytes(
    attachments,
    { type: 'file', attachment: ref },
    {
      maxBytes: 1024,
      signal: controller.signal,
      readHostFile: async (hostPath, options) => {
        hostReads.push({ hostPath, options });
        return fileBytes;
      },
    },
  );
  assert.equal(result.name, 'photo.jpeg');
  assert.equal(result.contentType, 'image/jpeg');
  assert.deepEqual(result.bytes, fileBytes);
  assert.equal(hostReads.length, 1);
  assert.equal(hostReads[0].hostPath, 'C:/attachments/photo.jpeg');
  assert.equal(hostReads[0].options.maxBytes, 1024);
  assert.equal(hostReads[0].options.signal, controller.signal);

  // A store with no readFileStream method also uses the host path directly.
  const direct = await readAttachmentBytes(
    { fileHostPath: () => 'C:/attachments/photo.jpeg' },
    { type: 'file', attachment: ref },
    { readHostFile: () => fileBytes },
  );
  assert.deepEqual(direct.bytes, fileBytes);

  // A promise-returning readFileStream that rejects as unsupported falls back too
  // (and its rejection is consumed rather than left unhandled).
  const promiseFallback = await readAttachmentBytes(
    {
      readFileStream: async () => {
        throw unsupported;
      },
      fileHostPath: () => 'C:/attachments/photo.jpeg',
    },
    { type: 'file', attachment: ref },
    { readHostFile: () => fileBytes },
  );
  assert.deepEqual(promiseFallback.bytes, fileBytes);
});

test('readAttachmentBytes reads a host file through fs when no injected reader is given', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'dsh-flowus-upload-'));
  try {
    const hostPath = join(dir, 'report.csv');
    const fileBytes = encoder.encode('a,b\n1,2\n');
    await writeFile(hostPath, fileBytes);
    const ref = { attachmentId: 'sha256:file', name: 'report.csv', bytes: fileBytes.byteLength };
    const attachments = {
      readFileStream: async function* () {
        throw Object.assign(new Error('The mounted attachment provider cannot read verbatim files.'), {
          code: 'ATTACHMENT_FILES_UNSUPPORTED',
        });
      },
      fileHostPath: () => hostPath,
    };
    const result = await readAttachmentBytes(attachments, { type: 'file', attachment: ref });
    assert.equal(result.name, 'report.csv');
    assert.equal(result.contentType, 'text/csv');
    assert.deepEqual(result.bytes, fileBytes);

    await assert.rejects(
      readAttachmentBytes(attachments, { type: 'file', attachment: ref }, { maxBytes: 4 }),
      /too large/u,
    );
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test('readAttachmentBytes enforces maxBytes before and during reads and rejects unsupported blocks', async () => {
  const imageBytes = new Uint8Array([1, 2, 3, 4]);
  let imageReads = 0;
  const imageAttachments = {
    readImage: async () => {
      imageReads += 1;
      return { data: imageBytes };
    },
  };
  const imageRef = { attachmentId: 'sha256:img', mediaType: 'image/png', bytes: imageBytes.byteLength };
  await assert.rejects(
    readAttachmentBytes(imageAttachments, { type: 'image', attachment: imageRef }, { maxBytes: 3 }),
    /too large/u,
  );
  assert.equal(imageReads, 0, 'a declared image size above maxBytes is rejected before readImage');

  await assert.rejects(
    readAttachmentBytes(imageAttachments, { type: 'image', attachment: { ...imageRef, bytes: 1 } }, { maxBytes: 3 }),
    /too large/u,
  );
  assert.equal(imageReads, 1, 'actual image bytes are re-checked after readImage');

  let fileStreams = 0;
  const fileAttachments = {
    readFileStream: async function* () {
      fileStreams += 1;
      yield new Uint8Array([1]);
    },
  };
  const fileRef = { attachmentId: 'sha256:file', name: 'big.bin', bytes: 9 };
  await assert.rejects(
    readAttachmentBytes(fileAttachments, { type: 'file', attachment: fileRef }, { maxBytes: 8 }),
    /too large/u,
  );
  assert.equal(fileStreams, 0, 'a declared file size above maxBytes is rejected before the stream opens');

  let yielded = 0;
  const streaming = {
    readFileStream: async function* () {
      yielded += 1;
      yield new Uint8Array(6);
      yielded += 1;
      yield new Uint8Array(6);
      yielded += 1;
      yield new Uint8Array(6);
    },
  };
  // The declared size fits the limit, so only the running byte count can catch the overrun.
  const chunksRef = { attachmentId: 'sha256:file', name: 'chunks.bin', bytes: 9 };
  await assert.rejects(
    readAttachmentBytes(streaming, { type: 'file', attachment: chunksRef }, { maxBytes: 10 }),
    /too large/u,
  );
  assert.equal(yielded, 2, 'collection stops as soon as the running total exceeds maxBytes');

  await assert.rejects(
    readAttachmentBytes({}, { type: 'audio', attachment: {} }),
    /unsupported attachment block/u,
  );
  await assert.rejects(
    readAttachmentBytes(undefined, { type: 'image', attachment: imageRef }),
    /attachment storage is unavailable/u,
  );
  await assert.rejects(
    readAttachmentBytes({}, { type: 'image', attachment: imageRef }),
    /does not support reading images/u,
  );
  await assert.rejects(
    readAttachmentBytes(
      { readImage: async () => ({ data: new Uint8Array(0) }) },
      { type: 'image', attachment: imageRef },
    ),
    /empty/u,
  );
  await assert.rejects(
    readAttachmentBytes(
      { readFileStream: async function* () { yield new Uint8Array(0); } },
      { type: 'file', attachment: fileRef },
    ),
    /empty/u,
  );
});

test('readAttachmentBytes cancels an in-flight attachment read', async () => {
  const controller = new AbortController();
  const attachments = {
    readImage: (ref, signal) => new Promise((resolve, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    }),
  };
  const promise = readAttachmentBytes(
    attachments,
    { type: 'image', attachment: { attachmentId: 'img', mediaType: 'image/png', bytes: 4 } },
    { signal: controller.signal },
  );
  controller.abort();
  await assert.rejects(promise, (error) => {
    assert.equal(error.name, 'AbortError');
    assert.match(error.message, /cancel/iu);
    return true;
  });
});

// ---------------------------------------------------------------------------
// uploadBytesToPage
// ---------------------------------------------------------------------------

test('uploadBytesToPage runs create -> storage upload -> append with the same transaction and returns the block id', async () => {
  const bytes = encoder.encode('roadmap contents');
  const createResult = toolResult(transactionFor(bytes.byteLength));
  const appendResult = toolResult({ object: 'list', results: [{ object: 'block', id: BLOCK_ID }] });
  const { callTool, calls } = createCallTool({ create: createResult, append: appendResult });
  const { fetchImpl, calls: fetchCalls } = recordingFetch(() => ({ ok: true, status: 200 }));
  const logs = [];
  const result = await uploadBytesToPage({
    callTool,
    pageId: PAGE_ID,
    filename: 'roadmap.pdf',
    contentType: 'application/pdf',
    bytes,
    fetchImpl,
    log: (message) => logs.push(message),
  });

  assert.deepEqual(result, { name: 'roadmap.pdf', size: bytes.byteLength, blockId: BLOCK_ID });
  assert.equal(calls.length, 2);
  assert.equal(calls[0].rawName, 'flowus_create_file_upload');
  assert.deepEqual(calls[0].args, {
    filename: 'roadmap.pdf',
    content_type: 'application/pdf',
    content_length: bytes.byteLength,
    parent_page_id: PAGE_ID,
  });
  assert.ok(calls[0].options.signal instanceof AbortSignal);
  assert.equal(calls[1].rawName, 'flowus_append_hosted_file');
  assert.deepEqual(calls[1].args, { block_id: PAGE_ID, oss_name: OSS_NAME, size: bytes.byteLength });
  assert.equal(calls[1].args.oss_name, createResult.structuredContent.oss_name);
  assert.equal(calls[1].args.size, createResult.structuredContent.size);

  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].url, SECRET_UPLOAD_URL);
  const init = fetchCalls[0].init;
  assert.equal(init.method, 'PUT');
  assert.deepEqual(init.headers, SECRET_HEADERS);
  assert.notEqual(init.headers, createResult.structuredContent.headers, 'headers are copied, not exposed by identity');
  assert.equal(init.body, bytes);
  assert.equal(init.redirect, 'follow');
  assert.ok(init.signal instanceof AbortSignal);
  assert.equal(calls[1].options.signal, init.signal, 'one combined signal covers the whole transaction');

  const resultText = JSON.stringify({ result, logs });
  assert.ok(!resultText.includes(SECRET_UPLOAD_URL));
  assert.ok(!resultText.includes('base64-callback-secret'));
  assert.ok(logs.some((line) => line.includes('uploading') && line.includes('roadmap.pdf')));
  assert.ok(logs.some((line) => line.includes('uploaded') && line.includes(BLOCK_ID)));
});

test('uploadBytesToPage falls back to JSON text projections when structuredContent is absent', async () => {
  const bytes = encoder.encode('fallback');
  const transaction = transactionFor(bytes.byteLength);
  const { callTool, calls } = createCallTool({
    create: textToolResult(JSON.stringify(transaction)),
    append: textToolResult(
      'File appended:\n' + JSON.stringify({ object: 'list', results: [{ id: 'block-from-text' }] }),
    ),
  });
  const { fetchImpl, calls: fetchCalls } = recordingFetch();
  const result = await uploadBytesToPage({
    callTool,
    pageId: PAGE_ID,
    filename: 'notes.bin',
    contentType: 'application/octet-stream',
    bytes,
    fetchImpl,
  });
  assert.deepEqual(result, { name: 'notes.bin', size: bytes.byteLength, blockId: 'block-from-text' });
  assert.equal(calls.length, 2);
  assert.deepEqual(calls[1].args, { block_id: PAGE_ID, oss_name: OSS_NAME, size: bytes.byteLength });
  assert.equal(fetchCalls.length, 1);
  assert.equal(fetchCalls[0].init.method, 'PUT');
});

test('uploadBytesToPage succeeds without a block id when append returns no parseable block list', async () => {
  const bytes = encoder.encode('no id');
  const { callTool } = createCallTool({
    create: toolResult(transactionFor(bytes.byteLength)),
    append: textToolResult('Appended.'),
  });
  const { fetchImpl } = recordingFetch();
  const result = await uploadBytesToPage({
    callTool,
    pageId: PAGE_ID,
    filename: 'plain.txt',
    contentType: 'text/plain',
    bytes,
    fetchImpl,
  });
  assert.deepEqual(result, { name: 'plain.txt', size: bytes.byteLength });
});

test('uploadBytesToPage refuses to upload or append when the transaction size does not match the bytes', async () => {
  const bytes = encoder.encode('12345');
  const mismatch = transactionFor(bytes.byteLength + 1);
  const { callTool, calls } = createCallTool({
    create: toolResult(mismatch),
    append: toolResult({ results: [{ id: BLOCK_ID }] }),
  });
  const { fetchImpl, calls: fetchCalls } = recordingFetch();
  const logs = [];
  await assert.rejects(
    uploadBytesToPage({
      callTool,
      pageId: PAGE_ID,
      filename: 'five.txt',
      contentType: 'text/plain',
      bytes,
      fetchImpl,
      log: (message) => logs.push(message),
    }),
    (error) => {
      assert.match(error.message, /declared 6 bytes but the file is 5 bytes/u);
      assert.ok(error.message.length <= 300);
      assertNoSecrets(error.message);
      return true;
    },
  );
  assert.equal(calls.length, 1, 'append_hosted_file is never called');
  assert.equal(fetchCalls.length, 0, 'the mismatched transaction never uploads bytes');
  assertNoSecrets(logs.join('\n'));
});

test('uploadBytesToPage fails without appending when storage rejects the upload', async () => {
  const bytes = encoder.encode('rejected');
  const { callTool, calls } = createCallTool({
    create: toolResult(transactionFor(bytes.byteLength)),
    append: toolResult({ results: [{ id: BLOCK_ID }] }),
  });
  const { fetchImpl, calls: fetchCalls } = recordingFetch(() => ({ ok: false, status: 403 }));
  const logs = [];
  await assert.rejects(
    uploadBytesToPage({
      callTool,
      pageId: PAGE_ID,
      filename: 'secret.pdf',
      contentType: 'application/pdf',
      bytes,
      fetchImpl,
      log: (message) => logs.push(message),
    }),
    (error) => {
      assert.match(error.message, /HTTP 403|rejected by storage/iu);
      assert.ok(error.message.length <= 300);
      assertNoSecrets(error.message);
      return true;
    },
  );
  assert.equal(fetchCalls.length, 1);
  assert.equal(calls.length, 1, 'append is not called after a non-2xx storage response');
  assertNoSecrets(logs.join('\n'));
});

test('uploadBytesToPage surfaces create and append tool errors as sanitized errors', async () => {
  const bytes = encoder.encode('tool error');
  // A create error is surfaced and stops the transaction before any fetch.
  {
    const createText = 'FlowUs rejected https://cos.example.com/upload/secret-object?signature=do-not-leak with 403';
    const { callTool, calls } = createCallTool({
      create: { text: createText, blocks: [{ type: 'text', text: createText }], isError: true },
      append: toolResult({ results: [{ id: BLOCK_ID }] }),
    });
    const { fetchImpl, calls: fetchCalls } = recordingFetch();
    await assert.rejects(
      uploadBytesToPage({ callTool, pageId: PAGE_ID, filename: 'a.txt', contentType: 'text/plain', bytes, fetchImpl }),
      (error) => {
        assert.match(error.message, /flowus_create_file_upload reported an error/u);
        assert.ok(!error.message.includes('https://'));
        assert.ok(error.message.length <= 300);
        return true;
      },
    );
    assert.equal(fetchCalls.length, 0);
    assert.equal(calls.length, 1);
  }
  // An append error surfaces the sanitized, secret-redacted tool text.
  {
    const appendText = 'append failed for ' + SECRET_UPLOAD_URL + ' headers ' + JSON.stringify(SECRET_HEADERS);
    const { callTool, calls } = createCallTool({
      create: toolResult(transactionFor(bytes.byteLength)),
      append: { text: appendText, blocks: [{ type: 'text', text: appendText }], isError: true },
    });
    const { fetchImpl, calls: fetchCalls } = recordingFetch();
    const logs = [];
    await assert.rejects(
      uploadBytesToPage({
        callTool,
        pageId: PAGE_ID,
        filename: 'a.txt',
        contentType: 'text/plain',
        bytes,
        fetchImpl,
        log: (message) => logs.push(message),
      }),
      (error) => {
        assert.match(error.message, /flowus_append_hosted_file reported an error/u);
        assert.ok(error.message.length <= 300);
        assertNoSecrets(error.message);
        assertNoSecrets(logs.join('\n'));
        return true;
      },
    );
    assert.equal(fetchCalls.length, 1);
    assert.equal(calls.length, 2);
  }
});

test('uploadBytesToPage rejects missing or malformed upload transactions before uploading', async () => {
  const bytes = encoder.encode('malformed');
  const cases = [
    { label: 'no transaction at all', create: textToolResult('FlowUs is having a quiet day.'), pattern: /returned no upload transaction/u },
    { label: 'missing upload_url', create: toolResult(transactionFor(bytes.byteLength, { upload_url: undefined })), pattern: /missing upload_url/u },
    { label: 'invalid URL', create: toolResult(transactionFor(bytes.byteLength, { upload_url: 'not a url' })), pattern: /invalid upload_url/u },
    { label: 'non-http URL', create: toolResult(transactionFor(bytes.byteLength, { upload_url: 'ftp://cos.example.com/upload/file' })), pattern: /must be an http/u },
    { label: 'unsupported method', create: toolResult(transactionFor(bytes.byteLength, { method: 'DELETE' })), pattern: /unsupported HTTP method/u },
    { label: 'headers not a record', create: toolResult(transactionFor(bytes.byteLength, { headers: ['nope'] })), pattern: /invalid headers/u },
    { label: 'header value not a string', create: toolResult(transactionFor(bytes.byteLength, { headers: { 'x-cos-callback': 123 } })), pattern: /invalid headers/u },
    { label: 'empty oss_name', create: toolResult(transactionFor(bytes.byteLength, { oss_name: '   ' })), pattern: /missing oss_name/u },
    { label: 'invalid size', create: toolResult(transactionFor(bytes.byteLength, { size: 0 })), pattern: /invalid size/u },
  ];
  for (const testCase of cases) {
    const { callTool, calls } = createCallTool({
      create: testCase.create,
      append: toolResult({ results: [{ id: BLOCK_ID }] }),
    });
    const { fetchImpl, calls: fetchCalls } = recordingFetch();
    const logs = [];
    const error = await rejectionOf(
      uploadBytesToPage({
        callTool,
        pageId: PAGE_ID,
        filename: 'bad.bin',
        contentType: 'application/octet-stream',
        bytes,
        fetchImpl,
        log: (message) => logs.push(message),
      }),
    );
    assert.match(error.message, testCase.pattern, testCase.label);
    assert.ok(error.message.length <= 300, testCase.label + ': message too long');
    assert.ok(!error.message.includes('cos.example.com'), testCase.label + ': leaked the upload URL');
    assert.ok(!error.message.includes('ftp://'), testCase.label + ': leaked the non-http URL');
    assert.ok(!error.message.includes('base64-callback-secret'), testCase.label + ': leaked a header value');
    assert.ok(!error.message.includes('x-cos-callback'), testCase.label + ': leaked a header name');
    assert.equal(fetchCalls.length, 0, testCase.label + ': fetch must not run');
    assert.equal(calls.length, 1, testCase.label + ': append must not run');
    assert.ok(!logs.join(' ').includes('cos.example.com'), testCase.label + ': log leaked the URL');
  }
});

test('uploadBytesToPage scrubs the upload URL and headers from thrown errors, logs, and results', async () => {
  const bytes = encoder.encode('sensitive');
  {
    const { callTool, calls } = createCallTool({
      create: toolResult(transactionFor(bytes.byteLength)),
      append: toolResult({ results: [{ id: BLOCK_ID }] }),
    });
    const fetchError = new Error(
      'PUT ' + SECRET_UPLOAD_URL + ' failed with headers ' + JSON.stringify(SECRET_HEADERS),
    );
    const { fetchImpl } = recordingFetch(() => {
      throw fetchError;
    });
    const logs = [];
    await assert.rejects(
      uploadBytesToPage({
        callTool,
        pageId: PAGE_ID,
        filename: 'roadmap.pdf',
        contentType: 'application/pdf',
        bytes,
        fetchImpl,
        log: (message) => logs.push(message),
      }),
      (error) => {
        assert.match(error.message, /upload request failed/u);
        assert.ok(error.message.length <= 300);
        assertNoSecrets(error.message);
        assertNoSecrets(logs.join('\n'));
        return true;
      },
    );
    assert.equal(calls.length, 1, 'append is not called when the storage request fails');
  }
  // A successful result carries only the public fields, never transaction credentials.
  {
    const { callTool } = createCallTool({
      create: toolResult(transactionFor(bytes.byteLength)),
      append: toolResult({ results: [{ id: BLOCK_ID }] }),
    });
    const { fetchImpl } = recordingFetch();
    const result = await uploadBytesToPage({
      callTool,
      pageId: PAGE_ID,
      filename: 'roadmap.pdf',
      contentType: 'application/pdf',
      bytes,
      fetchImpl,
    });
    assert.deepEqual(Object.keys(result).sort(), ['blockId', 'name', 'size']);
    assertNoSecrets(JSON.stringify(result));
  }
});

test('uploadBytesToPage validates its inputs and limits before calling FlowUs', async () => {
  const bytes = encoder.encode('abcd');
  let calls = 0;
  const countingCallTool = async () => {
    calls += 1;
    return toolResult(transactionFor(bytes.byteLength));
  };
  const base = {
    callTool: countingCallTool,
    pageId: PAGE_ID,
    filename: 'a.txt',
    contentType: 'text/plain',
    bytes,
  };
  await assert.rejects(uploadBytesToPage({ ...base, bytes: new Uint8Array(0) }), /empty/u);
  await assert.rejects(uploadBytesToPage({ ...base, maxBytes: 3 }), /too large/u);
  await assert.rejects(uploadBytesToPage({ ...base, callTool: undefined }), /connected FlowUs session/u);
  await assert.rejects(uploadBytesToPage({ ...base, pageId: '  ' }), /target page id/u);
  await assert.rejects(uploadBytesToPage({ ...base, filename: '' }), /filename/u);
  await assert.rejects(uploadBytesToPage({ ...base, contentType: '' }), /content type/u);
  await assert.rejects(uploadBytesToPage({ ...base, bytes: 'not bytes' }), /Uint8Array/u);
  await assert.rejects(uploadBytesToPage(undefined), /options object/u);
  assert.equal(calls, 0);
});

test('uploadBytesToPage cancels promptly on caller abort', async () => {
  const bytes = encoder.encode('cancel me');
  // Already aborted: no tool call, no fetch.
  {
    const controller = new AbortController();
    controller.abort();
    const { callTool, calls } = createCallTool({ create: toolResult(transactionFor(bytes.byteLength)) });
    const { fetchImpl, calls: fetchCalls } = recordingFetch();
    const error = await rejectionOf(
      uploadBytesToPage({
        callTool,
        pageId: PAGE_ID,
        filename: 'cancel.txt',
        contentType: 'text/plain',
        bytes,
        fetchImpl,
        signal: controller.signal,
      }),
    );
    assert.equal(error.name, 'AbortError');
    assert.match(error.message, /cancel/iu);
    assert.equal(calls.length, 0);
    assert.equal(fetchCalls.length, 0);
  }
  // Aborted while the storage request is in flight: append never runs.
  {
    const controller = new AbortController();
    const { callTool, calls } = createCallTool({
      create: toolResult(transactionFor(bytes.byteLength)),
      append: toolResult({ results: [{ id: BLOCK_ID }] }),
    });
    let fetchSignal;
    let markStarted;
    const fetchStarted = new Promise((resolve) => {
      markStarted = resolve;
    });
    const fetchImpl = (url, init) => new Promise((resolve, reject) => {
      fetchSignal = init.signal;
      markStarted();
      init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
    });
    const logs = [];
    const promise = uploadBytesToPage({
      callTool,
      pageId: PAGE_ID,
      filename: 'cancel.txt',
      contentType: 'text/plain',
      bytes,
      fetchImpl,
      signal: controller.signal,
      log: (message) => logs.push(message),
    });
    await fetchStarted;
    assert.ok(fetchSignal instanceof AbortSignal);
    controller.abort();
    const error = await rejectionOf(promise);
    assert.equal(error.name, 'AbortError');
    assert.match(error.message, /cancel/iu);
    assert.ok(error.message.length <= 300);
    assertNoSecrets(error.message);
    assertNoSecrets(logs.join('\n'));
    assert.equal(calls.length, 1, 'append is not called after cancellation');
  }
});

test('uploadBytesToPage times out a stalled storage request without appending', async () => {
  const bytes = encoder.encode('slow');
  const { callTool, calls } = createCallTool({
    create: toolResult(transactionFor(bytes.byteLength)),
    append: toolResult({ results: [{ id: BLOCK_ID }] }),
  });
  let fetchSignal;
  const fetchImpl = (url, init) => new Promise((resolve, reject) => {
    fetchSignal = init.signal;
    init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
  });
  const logs = [];
  const error = await rejectionOf(
    uploadBytesToPage({
      callTool,
      pageId: PAGE_ID,
      filename: 'slow.txt',
      contentType: 'text/plain',
      bytes,
      fetchImpl,
      timeoutMs: 25,
      log: (message) => logs.push(message),
    }),
  );
  assert.equal(error.name, 'TimeoutError');
  assert.match(error.message, /timed out|timeout/iu);
  assert.ok(error.message.length <= 300);
  assertNoSecrets(error.message);
  assertNoSecrets(logs.join('\n'));
  assert.equal(calls.length, 1, 'append is not called after a timeout');
  assert.ok(fetchSignal instanceof AbortSignal);
  assert.equal(fetchSignal.aborted, true, 'the timeout aborts the storage request');
});

// ---------------------------------------------------------------------------
// uploadBlocksToPage
// ---------------------------------------------------------------------------

test('uploadBlocksToPage uploads sequentially, continues past failed blocks, and reports both sides', async () => {
  const imageBytes = new Uint8Array([9, 8, 7, 6]);
  const rejectedBytes = encoder.encode('rejected!');
  const goodBytes = encoder.encode('good');
  const events = [];
  const attachments = {
    readImage: async (ref) => {
      events.push('read:image:' + ref.attachmentId);
      return { data: imageBytes };
    },
    readFileStream: async function* (ref) {
      events.push('read:file:' + ref.name);
      if (ref.name === 'broken.txt') {
        yield new Uint8Array([1]);
        throw Object.assign(new Error('Stored file attachment failed integrity verification.'), {
          code: 'ATTACHMENT_CORRUPT',
        });
      }
      if (ref.name === 'rejected.txt') {
        yield rejectedBytes;
        return;
      }
      yield goodBytes;
    },
  };
  const imageRef = { attachmentId: 'img-1', mediaType: 'image/png', bytes: imageBytes.byteLength };
  const blocks = [
    { type: 'image', attachment: imageRef },
    { type: 'file', attachment: { attachmentId: 'file-bad', name: 'broken.txt', bytes: 1 } },
    { type: 'file', attachment: { attachmentId: 'file-rej', name: 'rejected.txt', bytes: rejectedBytes.byteLength } },
    { type: 'file', attachment: { attachmentId: 'file-good', name: 'good.txt', bytes: goodBytes.byteLength } },
  ];
  const createArgs = [];
  const appendArgs = [];
  const callTool = async (rawName, args) => {
    if (rawName === 'flowus_create_file_upload') {
      events.push('create:' + args.filename);
      createArgs.push(args);
      return toolResult(transactionFor(args.content_length, { oss_name: 'oss/' + args.filename }));
    }
    if (rawName === 'flowus_append_hosted_file') {
      events.push('append:' + args.oss_name);
      appendArgs.push(args);
      return toolResult({ object: 'list', results: [{ object: 'block', id: 'block-' + args.oss_name }] });
    }
    throw new Error('unexpected tool ' + rawName);
  };
  const { fetchImpl } = recordingFetch((url, init) => {
    events.push('fetch:' + init.body.byteLength);
    if (init.body.byteLength === rejectedBytes.byteLength) return { ok: false, status: 500 };
    return { ok: true, status: 200 };
  });
  const logs = [];
  const result = await uploadBlocksToPage({
    blocks,
    pageId: PAGE_ID,
    attachments,
    callTool,
    fetchImpl,
    log: (message) => logs.push(message),
  });

  assert.deepEqual(result.uploaded, [
    { name: 'image.png', size: 4, blockId: 'block-oss/image.png' },
    { name: 'good.txt', size: 4, blockId: 'block-oss/good.txt' },
  ]);
  assert.equal(result.failed.length, 2);
  assert.deepEqual(result.failed.map((entry) => entry.name), ['broken.txt', 'rejected.txt']);
  assert.match(result.failed[0].error, /could not read file attachment "broken.txt"/u);
  assert.match(result.failed[0].error, /integrity/u);
  assert.equal(result.failed[1].error, 'flowus: the upload was rejected by storage (HTTP 500)');
  assertNoSecrets(result.failed.map((entry) => entry.error).join('\n'));
  assertNoSecrets(logs.join('\n'));

  // Sequential: each block's read -> create -> fetch -> append finishes before the next read.
  assert.deepEqual(events, [
    'read:image:img-1',
    'create:image.png',
    'fetch:4',
    'append:oss/image.png',
    'read:file:broken.txt',
    'read:file:rejected.txt',
    'create:rejected.txt',
    'fetch:9',
    'read:file:good.txt',
    'create:good.txt',
    'fetch:4',
    'append:oss/good.txt',
  ]);
  // Image metadata came from the attachment reference; the append reused the exact transaction.
  assert.deepEqual(createArgs[0], {
    filename: 'image.png',
    content_type: 'image/png',
    content_length: 4,
    parent_page_id: PAGE_ID,
  });
  assert.deepEqual(appendArgs, [
    { block_id: PAGE_ID, oss_name: 'oss/image.png', size: 4 },
    { block_id: PAGE_ID, oss_name: 'oss/good.txt', size: 4 },
  ]);
  assert.equal(createArgs.length, 3, 'the failed read and the rejected upload were not retried');
});

test('uploadBlocksToPage reports per-block failures when the attachment store is missing', async () => {
  const blocks = [
    { type: 'image', attachment: { attachmentId: 'img', mediaType: 'image/png', bytes: 4 } },
    { type: 'file', attachment: { attachmentId: 'f', name: 'notes.txt', bytes: 3 } },
  ];
  let callCount = 0;
  const callTool = async () => {
    callCount += 1;
    throw new Error('must not be called');
  };
  const result = await uploadBlocksToPage({ blocks, pageId: PAGE_ID, attachments: undefined, callTool });
  assert.deepEqual(result.uploaded, []);
  assert.equal(result.failed.length, 2);
  assert.deepEqual(result.failed.map((entry) => entry.name), ['image.png', 'notes.txt']);
  for (const entry of result.failed) {
    assert.match(entry.error, /attachment storage is unavailable/u);
    assert.ok(entry.error.length <= 300);
  }
  assert.equal(callCount, 0);
});

test('uploadBlocksToPage stops and throws when the caller cancels mid-batch', async () => {
  const controller = new AbortController();
  const bytes = encoder.encode('one');
  const readOrder = [];
  const attachments = {
    readFileStream: async function* (ref) {
      readOrder.push(ref.name);
      if (ref.name === 'second.txt') {
        controller.abort();
        yield new Uint8Array([1, 2, 3]);
        return;
      }
      yield bytes;
    },
  };
  const { callTool, calls } = createCallTool({
    create: toolResult(transactionFor(bytes.byteLength)),
    append: toolResult({ results: [{ id: BLOCK_ID }] }),
  });
  const fetchImpl = async () => ({ ok: true, status: 200 });
  const blocks = [
    { type: 'file', attachment: { attachmentId: 'f1', name: 'first.txt', bytes: 3 } },
    { type: 'file', attachment: { attachmentId: 'f2', name: 'second.txt', bytes: 3 } },
    { type: 'file', attachment: { attachmentId: 'f3', name: 'third.txt', bytes: 3 } },
  ];
  const error = await rejectionOf(
    uploadBlocksToPage({ blocks, pageId: PAGE_ID, attachments, callTool, fetchImpl, signal: controller.signal }),
  );
  assert.equal(error.name, 'AbortError');
  assert.match(error.message, /cancel/iu);
  assert.ok(error.message.length <= 300);
  assert.deepEqual(readOrder, ['first.txt', 'second.txt'], 'the third block is never read');
  assert.equal(calls.length, 2, 'only the first block reached create/append');
});

test('uploadBlocksToPage refuses to start when the signal is already aborted', async () => {
  const controller = new AbortController();
  controller.abort();
  let reads = 0;
  const attachments = {
    readFileStream: async function* () {
      reads += 1;
      yield new Uint8Array([1]);
    },
  };
  const error = await rejectionOf(
    uploadBlocksToPage({
      blocks: [{ type: 'file', attachment: { attachmentId: 'f', name: 'a.txt', bytes: 1 } }],
      pageId: PAGE_ID,
      attachments,
      callTool: async () => {
        throw new Error('must not be called');
      },
      signal: controller.signal,
    }),
  );
  assert.equal(error.name, 'AbortError');
  assert.match(error.message, /cancel/iu);
  assert.equal(reads, 0);
});

test('uploadBlocksToPage reports a per-block timeout and still uploads later blocks', async () => {
  const bytes = encoder.encode('slot');
  const attachments = {
    readFileStream: async function* () {
      yield bytes;
    },
  };
  let createCount = 0;
  let stalled = false;
  const callTool = async (rawName, args) => {
    if (rawName === 'flowus_create_file_upload') {
      createCount += 1;
      return toolResult(transactionFor(args.content_length, { oss_name: 'oss/' + args.filename }));
    }
    return toolResult({ results: [{ id: 'block-ok' }] });
  };
  const fetchImpl = (url, init) => {
    if (!stalled) {
      stalled = true;
      return new Promise((resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')), { once: true });
      });
    }
    return Promise.resolve({ ok: true, status: 200 });
  };
  const logs = [];
  const result = await uploadBlocksToPage({
    blocks: [
      { type: 'file', attachment: { attachmentId: 'f1', name: 'slow.txt', bytes: 4 } },
      { type: 'file', attachment: { attachmentId: 'f2', name: 'fast.txt', bytes: 4 } },
    ],
    pageId: PAGE_ID,
    attachments,
    callTool,
    fetchImpl,
    timeoutMs: 25,
    log: (message) => logs.push(message),
  });
  assert.deepEqual(result.uploaded, [{ name: 'fast.txt', size: 4, blockId: 'block-ok' }]);
  assert.equal(result.failed.length, 1);
  assert.equal(result.failed[0].name, 'slow.txt');
  assert.match(result.failed[0].error, /timed out|timeout/iu);
  assert.equal(createCount, 2, 'the timed-out block is not retried; the next block still runs');
  assertNoSecrets(result.failed[0].error);
  assertNoSecrets(logs.join('\n'));
});

test('uploadBlocksToPage validates its own arguments', async () => {
  await assert.rejects(uploadBlocksToPage(undefined), /options object/u);
  await assert.rejects(
    uploadBlocksToPage({ blocks: 'nope', pageId: PAGE_ID, callTool: async () => ({}) }),
    /array of attachment blocks/u,
  );
  await assert.rejects(uploadBlocksToPage({ blocks: [], callTool: async () => ({}) }), /target page id/u);
  await assert.rejects(uploadBlocksToPage({ blocks: [], pageId: PAGE_ID }), /connected FlowUs session/u);
  const empty = await uploadBlocksToPage({ blocks: [], pageId: PAGE_ID, callTool: async () => ({}) });
  assert.deepEqual(empty, { uploaded: [], failed: [] });
});
