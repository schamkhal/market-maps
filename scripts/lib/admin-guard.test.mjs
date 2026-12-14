import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { refuseWrite, readBody, staleRevision, revisionOf, writeAtomic, newToken, TOKEN_HEADER, BODY_LIMIT } from './admin-guard.mjs';

const port = 4321;
const token = newToken();
// A save as the admin page sends it.
const save = (headers = {}) => ({
  method: 'POST',
  headers: { host: `127.0.0.1:${port}`, origin: `http://127.0.0.1:${port}`, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', 'content-length': '200', [TOKEN_HEADER]: token, ...headers },
});
const refused = req => refuseWrite(req, { token, port });

test('a save from the admin page with its token is let through', () => {
  assert.equal(refused(save()), null);
  assert.equal(refused(save({ host: `localhost:${port}`, origin: `http://localhost:${port}` })), null);
  // A script on the owner's own machine (curl, say) sends no Origin.
  assert.equal(refused(save({ origin: undefined, 'sec-fetch-site': undefined })), null);
});
test('a save without the token, or with a wrong one, is refused', () => {
  assert.equal(refused(save({ [TOKEN_HEADER]: undefined })).status, 403);
  assert.equal(refused(save({ [TOKEN_HEADER]: 'guess' })).status, 403);
  assert.equal(refused(save({ [TOKEN_HEADER]: newToken() })).status, 403);
});
test('a save from another site is refused, even with the token', () => {
  assert.match(refused(save({ origin: 'https://evil.example' })).error, /another site/);
  assert.equal(refused(save({ origin: 'null' })).status, 403);
  assert.equal(refused(save({ 'sec-fetch-site': 'cross-site' })).status, 403);
  // A page on another name that resolves to this machine.
  assert.equal(refused(save({ host: `attacker.example:${port}` })).status, 403);
});
test('only JSON POSTs of a bounded size are accepted', () => {
  assert.equal(refused({ ...save(), method: 'GET' }).status, 405);
  // A plain form post needs no preflight, so it must not get through.
  assert.equal(refused(save({ 'content-type': 'text/plain' })).status, 415);
  assert.equal(refused(save({ 'content-type': 'application/x-www-form-urlencoded' })).status, 415);
  assert.equal(refused(save({ 'content-length': String(BODY_LIMIT + 1) })).status, 413);
});
test('a body past the limit is refused while it is read', async () => {
  assert.equal(await readBody(Readable.from([Buffer.from('{"a":'), Buffer.from('1}')])), '{"a":1}');
  await assert.rejects(readBody(Readable.from([Buffer.alloc(600), Buffer.alloc(600)]), 1000), e => e.status === 413);
});
test('a save made from an older copy of the file is refused', () => {
  const now = revisionOf('{"a":1}\n');
  assert.equal(staleRevision(now, now), null);
  assert.match(staleRevision(revisionOf('{"a":0}\n'), now), /changed since this page loaded/);
  assert.match(staleRevision(undefined, now), /did not say which version/);
  assert.notEqual(revisionOf('{"a":1}\n'), revisionOf('{"a":1} \n'), 'any change to the text changes the revision');
});
test('files are written whole and leave no temporary file behind', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'admin-guard-'));
  try {
    const file = path.join(dir, 'market.json');
    fs.writeFileSync(file, '{"old":true}\n');
    writeAtomic(file, '{"new":true}\n');
    assert.equal(fs.readFileSync(file, 'utf8'), '{"new":true}\n');
    assert.deepEqual(fs.readdirSync(dir), ['market.json']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
