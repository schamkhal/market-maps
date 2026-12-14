/**
 * What the local admin server (scripts/admin.mjs) checks before it writes a
 * data file, as small functions the tests can call without a server.
 *
 * The server listens on 127.0.0.1 only, but any page open in the owner's
 * browser can still send it a request. So a save must:
 *  - come from the admin's own pages: the Host is the admin's, any Origin is
 *    the admin's, and the browser does not mark it cross-site;
 *  - carry the token the server put in those pages when it started;
 *  - be JSON, and no larger than BODY_LIMIT;
 *  - name the revision of the file it was made from, so an edit made from a
 *    page opened before another save cannot silently overwrite that save.
 * Files are written to a temporary file and renamed into place, so a crash
 * mid-write never leaves half a data file.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const BODY_LIMIT = 2 * 1024 * 1024;   // a whole market file is about 400 KB
export const TOKEN_HEADER = 'x-admin-token';

export const newToken = () => crypto.randomBytes(24).toString('hex');
// A file's revision: a hash of its text. Any change to the file changes it.
export const revisionOf = text => crypto.createHash('sha256').update(String(text)).digest('hex').slice(0, 16);

const sameToken = (a, b) => typeof a === 'string' && typeof b === 'string' && a.length === b.length
  && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/**
 * @param req     { method, headers } (header names in lower case, as Node gives them)
 * @param options { token, port }
 * @returns null when the request may write, else { status, error }
 */
export function refuseWrite(req, { token, port }) {
  const headers = req.headers ?? {};
  const own = [`127.0.0.1:${port}`, `localhost:${port}`];
  if (req.method !== 'POST') return { status: 405, error: 'saves are POST requests' };
  if (!own.includes(String(headers.host ?? '').toLowerCase())) return { status: 403, error: 'not addressed to the admin server' };
  if (headers.origin != null && !own.map(host => `http://${host}`).includes(String(headers.origin).toLowerCase())) {
    return { status: 403, error: `refused a request from another site (${headers.origin})` };
  }
  if (headers['sec-fetch-site'] && !['same-origin', 'none'].includes(headers['sec-fetch-site'])) {
    return { status: 403, error: 'refused a cross-site request' };
  }
  if (!sameToken(headers[TOKEN_HEADER], token)) return { status: 403, error: 'missing or wrong admin token: reload the admin page' };
  if (!/^application\/json\b/i.test(String(headers['content-type'] ?? ''))) return { status: 415, error: 'a save must be sent as application/json' };
  const length = Number(headers['content-length']);
  if (Number.isFinite(length) && length > BODY_LIMIT) return { status: 413, error: `the request is larger than ${BODY_LIMIT} bytes` };
  return null;
}

// The request body as text, refusing once it passes `limit` bytes.
export async function readBody(req, limit = BODY_LIMIT) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) {
      const error = new Error(`the request is larger than ${limit} bytes`);
      error.status = 413;
      throw error;
    }
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Refuses a save made from an older copy of the file than the one on disk.
export function staleRevision(sent, current) {
  if (!sent) return 'this page did not say which version of the file it edited: reload it';
  if (sent !== current) return 'the file changed since this page loaded it (another save, or an edit on disk): reload the page, then make the change again';
  return null;
}

// Writes the whole file next to its target, then renames it into place.
export function writeAtomic(file, text) {
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(temp, text);
  fs.renameSync(temp, file);
}
