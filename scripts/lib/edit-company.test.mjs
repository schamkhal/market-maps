import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyEdits, editableFields } from './edit-company.mjs';
import { validateMarket } from './validate-market.mjs';

const dataset = JSON.parse(fs.readFileSync(new URL('../../data/markets/personal-ai-agents.json', import.meta.url), 'utf8'));
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
// What the browser posts when nothing is touched: every field's current value.
const untouched = (doc, id) => {
  const c = doc.companies.find(x => x.id === id);
  return Object.fromEntries(editableFields(doc.market).map(f => [f.path, get(c, f.path) == null ? '' : String(get(c, f.path))]));
};
const save = (id, change = {}, locked) => {
  const doc = structuredClone(dataset);
  const c = doc.companies.find(x => x.id === id);
  const result = applyEdits(doc, { id, values: { ...untouched(doc, id), ...change }, locked: locked ?? c.locked }, { today: '2026-09-26' });
  return { doc, company: result.company, notes: result.notes, errors: validateMarket(doc).errors };
};

test('saving a company unchanged leaves the file valid and the company as it was', () => {
  for (const c of dataset.companies) {
    const { company, errors } = save(c.id);
    assert.deepEqual(errors, [], c.id);
    assert.deepEqual({ ...company, lastVerified: c.lastVerified }, c, `${c.id} changed on an untouched save`);
  }
});
test('a sourceless company never gains a hollow source object', () => {
  // The bug this module replaced: saving a company with no source wrote { url: null, publisher: null, date: null }.
  // Wajo is the map's only company with no round source since Lindy left the map.
  for (const id of ['wajo']) assert.equal(save(id).company.lastRound.source, null, id);
});
test('a valuation typed by hand is marked manual and locked, and needs its note', () => {
  const { company, notes, errors } = save('hark', { 'lastRound.postMoneyUsd': '7000000000', 'lastRound.note': '' });
  assert.equal(company.lastRound.postMoneyConfidence, 'manual');
  assert.ok(company.locked.includes('lastRound.postMoneyUsd'));
  assert.match(notes.join('\n'), /marked manual/);
  assert.match(errors.map(e => e.msg).join('\n'), /manual valuation must carry a note/, 'validation still asks what the figure is based on');
  const explained = save('hark', { 'lastRound.postMoneyUsd': '7000000000', 'lastRound.note': 'Founder told us directly.' });
  assert.deepEqual(explained.errors, []);
});
test('a new figure that arrives with its own source keeps its confidence', () => {
  const { company, notes } = save('hark', {
    'lastRound.postMoneyUsd': '7000000000',
    'lastRound.source.url': 'https://news.example/hark-7b', 'lastRound.source.publisher': 'Wire', 'lastRound.source.date': '2026-09-20',
  });
  assert.equal(company.lastRound.postMoneyConfidence, null);
  assert.ok(!company.locked.includes('lastRound.postMoneyUsd'));
  assert.deepEqual(notes, []);
});
test('a hand-typed funding total is manual and locked too', () => {
  const { company } = save('instinct', { 'metrics.totalRaisedUsd': '80000000' });
  assert.equal(company.metrics.totalRaisedConfidence, 'manual');
  assert.ok(company.locked.includes('metrics.totalRaisedUsd'));
});
test('clearing every source field removes the source', () => {
  const { company } = save('hark', { 'lastRound.source.url': '', 'lastRound.source.publisher': '', 'lastRound.source.date': '' });
  assert.equal(company.lastRound.source, null);
});
test('score fields follow the market axes', () => {
  const paths = editableFields(dataset.market).map(f => f.path);
  for (const axis of ['autonomy', 'breadth', 'distribution']) {
    assert.ok(paths.includes(`axes.${axis}.score`));
    assert.ok(paths.includes(`axes.${axis}.rationale`));
  }
});
test('a score change needs a reason and is logged, moving the map date up to the save', () => {
  assert.throws(() => save('hark', { 'axes.autonomy.score': '60' }), /say why/);
  const { doc, notes, errors } = save('hark', { 'axes.autonomy.score': '60', _scoreReason: 'Shows unprompted work now.' });
  assert.deepEqual(errors, [], 'an ordinary logged score edit passes validation');
  const entry = doc.market.scoreLog.at(-1);
  assert.equal(entry.date, '2026-09-26');
  assert.deepEqual(entry.changes, [{ id: 'hark', axis: 'autonomy', from: dataset.companies.find(c => c.id === 'hark').axes.autonomy.score, to: 60, why: 'Shows unprompted work now.' }]);
  assert.equal(doc.market.scoreLog.length, dataset.market.scoreLog.length + 1, 'earlier history is kept');
  assert.ok(doc.market.asOf >= '2026-09-26');
  assert.match(notes.join('\n'), /logged in the score log/);
  assert.equal(doc.companies.find(c => c.id === 'hark')._scoreReason, undefined, 'the reason is not stored on the company');
});
test('a score off the 5-point grid fails validation', () => {
  const { errors } = save('hark', { 'axes.autonomy.score': '56', _scoreReason: 'Test.' });
  assert.ok(errors.length > 0);
});
test('clearing a citation does not vouch for a new figure', () => {
  // Clearing the valuation's own source must not count as a new source.
  const { company, notes } = save('pally', {
    'lastRound.postMoneyUsd': '35000000',
    'lastRound.postMoneySource.url': '', 'lastRound.postMoneySource.publisher': '', 'lastRound.postMoneySource.date': '',
  });
  assert.equal(company.lastRound.postMoneyConfidence, 'manual');
  assert.ok(company.locked.includes('lastRound.postMoneyUsd'));
  assert.match(notes.join('\n'), /marked manual/);
});
test('a round size typed by hand is marked manual and locked', () => {
  // The guard used to cover valuations and totals but not the round itself.
  const { company, notes, errors } = save('hark', { 'lastRound.amountUsd': '750000000' });
  assert.equal(company.lastRound.confidence, 'manual');
  assert.ok(company.locked.includes('lastRound.amountUsd'));
  assert.match(notes.join('\n'), /Round size marked manual/);
  assert.equal(company.lastRound.postMoneyConfidence, 'reported', 'the cited valuation keeps its own confidence');
  assert.deepEqual(errors, []);
  // A new link with the new figure keeps the round as reported.
  const sourced = save('hark', { 'lastRound.amountUsd': '750000000', 'lastRound.source.url': 'https://example.com/hark-round' });
  assert.equal(sourced.company.lastRound.confidence, 'reported');
});
test('a second save from a form still showing the old confidence keeps the figure manual', () => {
  // Save once: a hand-typed valuation becomes manual. Then save again from the
  // same form, which still shows the old blank confidence, changing only the
  // description. The valuation must stay manual, not fall back to reported.
  const doc = structuredClone(dataset);
  const form = untouched(doc, 'hark');
  const first = { ...form, 'lastRound.postMoneyUsd': '7000000000', 'lastRound.note': 'Owner estimate.' };
  applyEdits(doc, { id: 'hark', values: first, locked: doc.companies.find(x => x.id === 'hark').locked }, { today: '2026-09-26' });
  const afterFirst = doc.companies.find(x => x.id === 'hark');
  assert.equal(afterFirst.lastRound.postMoneyConfidence, 'manual');
  const { company, notes } = applyEdits(doc, { id: 'hark', values: { ...first, description: 'A changed description for the second save.' }, locked: afterFirst.locked }, { today: '2026-09-26' });
  assert.equal(company.lastRound.postMoneyConfidence, 'manual');
  assert.match(notes.join('\n'), /kept as manual/);
  assert.deepEqual(validateMarket(doc).errors, []);
});
test('a hand-typed round and valuation together are both manual', () => {
  const { company, errors } = save('hark', { 'lastRound.amountUsd': '750000000', 'lastRound.postMoneyUsd': '7000000000', 'lastRound.note': 'Owner estimate.' });
  assert.equal(company.lastRound.confidence, 'manual');
  assert.equal(company.lastRound.postMoneyConfidence, 'manual');
  assert.ok(company.locked.includes('lastRound.amountUsd') && company.locked.includes('lastRound.postMoneyUsd'));
  assert.deepEqual(errors, []);
});
