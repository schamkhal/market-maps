import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { applyEdits, editableFields } from './edit-company.mjs';
import { validateMarket } from './validate-market.mjs';
import { raisedInLastYear } from './funding.mjs';

// The day of the test saves: after every entry already in the score log, as a
// real save would be.
const TODAY = '2026-12-20';

const dataset = JSON.parse(fs.readFileSync(new URL('../../data/markets/personal-ai-agents.json', import.meta.url), 'utf8'));
const get = (o, p) => p.split('.').reduce((a, k) => (a == null ? undefined : a[k]), o);
// What the browser posts when nothing is touched: every field's current value,
// a list one item per line as the admin page fills it (scripts/admin.mjs, field()).
const asPosted = v => (v == null ? '' : Array.isArray(v) ? v.join('\n') : String(v));
const untouched = (doc, id) => {
  const c = doc.companies.find(x => x.id === id);
  return Object.fromEntries(editableFields(doc.market).map(f => [f.path, asPosted(get(c, f.path))]));
};
const save = (id, change = {}, locked) => {
  const doc = structuredClone(dataset);
  const c = doc.companies.find(x => x.id === id);
  const result = applyEdits(doc, { id, values: { ...untouched(doc, id), ...change }, locked: locked ?? c.locked, newRound }, { today: TODAY });
  return { doc, company: result.company, notes: result.notes, errors: validateMarket(doc, { now: TODAY }).errors };
};
let newRound = false;
// A save with "Record a new round" ticked: the form's round fields start empty.
const saveNewRound = (id, change) => {
  newRound = true;
  try {
    const blank = Object.fromEntries(Object.keys(untouched(dataset, id)).filter(p => p.startsWith('lastRound.')).map(p => [p, '']));
    return save(id, { ...blank, 'lastRound.confidence': 'undisclosed', ...change });
  } finally { newRound = false; }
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
test('a score change needs a reason and is logged, and the map date stays put', () => {
  const hark = dataset.companies.find(c => c.id === 'hark');
  // One step above whatever the data holds, so a refresh that moves Hark does not break the test.
  const next = String(hark.axes.autonomy.score + 5);
  assert.throws(() => save('hark', { 'axes.autonomy.score': next }), /say why/);
  // From December 15, 2026 a changed score also names its product and evidence (rule 8).
  assert.match(save('hark', { 'axes.autonomy.score': next, _scoreReason: 'Shows unprompted work now.', 'axes.autonomy.product': '', 'axes.autonomy.evidence': '' }).errors.map(e => e.msg).join(), /names its product and lists its evidence/);
  const product = hark.axes.autonomy.rationale.match(/\b(Hark)\b/i)?.[1] ?? 'Hark';
  const { doc, notes, errors } = save('hark', {
    'axes.autonomy.score': next, _scoreReason: 'Shows unprompted work now.',
    'axes.autonomy.rationale': `${product} now works unprompted. ${hark.axes.autonomy.rationale}`,
    'axes.autonomy.product': product, 'axes.autonomy.evidence': `${hark.checks[0].url}\n\n`,
  });
  assert.deepEqual(errors, [], 'an ordinary logged score edit passes validation');
  assert.deepEqual(doc.companies.find(c => c.id === 'hark').axes.autonomy.evidence, [hark.checks[0].url], 'one URL per line, blank lines dropped');
  assert.equal(save('hark', { 'axes.autonomy.product': '', 'axes.autonomy.evidence': '' }).doc.companies.find(c => c.id === 'hark').axes.autonomy.product, undefined, 'left empty, the fields stay absent');
  const entry = doc.market.scoreLog.at(-1);
  assert.equal(entry.date, TODAY);
  assert.deepEqual(entry.changes, [{ id: 'hark', axis: 'autonomy', from: dataset.companies.find(c => c.id === 'hark').axes.autonomy.score, to: Number(next), why: 'Shows unprompted work now.' }]);
  assert.equal(doc.market.scoreLog.length, dataset.market.scoreLog.length + 1, 'earlier history is kept');
  assert.equal(doc.market.asOf, dataset.market.asOf, 'a save is not a refresh: the map date does not move');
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
  applyEdits(doc, { id: 'hark', values: first, locked: doc.companies.find(x => x.id === 'hark').locked }, { today: TODAY });
  const afterFirst = doc.companies.find(x => x.id === 'hark');
  assert.equal(afterFirst.lastRound.postMoneyConfidence, 'manual');
  const { company, notes } = applyEdits(doc, { id: 'hark', values: { ...first, description: 'A changed description for the second save.' }, locked: afterFirst.locked }, { today: TODAY });
  assert.equal(company.lastRound.postMoneyConfidence, 'manual');
  assert.match(notes.join('\n'), /kept as manual/);
  assert.deepEqual(validateMarket(doc, { now: TODAY }).errors, []);
});
test('a hand-typed round and valuation together are both manual', () => {
  const { company, errors } = save('hark', { 'lastRound.amountUsd': '750000000', 'lastRound.postMoneyUsd': '7000000000', 'lastRound.note': 'Owner estimate.' });
  assert.equal(company.lastRound.confidence, 'manual');
  assert.equal(company.lastRound.postMoneyConfidence, 'manual');
  assert.ok(company.locked.includes('lastRound.amountUsd') && company.locked.includes('lastRound.postMoneyUsd'));
  assert.deepEqual(errors, []);
});

// CODE-1: a new round used to replace the latest one, so the old round left the
// record and the 12-month total. Recording a new round keeps the old one.
const roundD = {
  'lastRound.series': 'Series B', 'lastRound.amountUsd': '50000000', 'lastRound.date': '2026-12-09', 'lastRound.confidence': 'reported',
  'lastRound.source.url': 'https://news.example/hark-series-b', 'lastRound.source.publisher': 'Wire', 'lastRound.source.date': '2026-12-09',
};
test('recording a new round moves the old one into the funding history', () => {
  const was = dataset.companies.find(c => c.id === 'hark');
  const { doc, company, notes, errors } = saveNewRound('hark', roundD);
  assert.deepEqual(errors, []);
  assert.equal(company.lastRound.series, 'Series B');
  assert.equal(company.lastRound.amountUsd, 50000000);
  assert.equal(company.lastRound.confidence, 'reported', 'a new round that comes with its source keeps its confidence');
  assert.equal(company.lastRound.postMoneyUsd, null, 'nothing of the old round is carried into the new one');
  assert.deepEqual(company.earlierRounds[0], { ...was.lastRound, source: was.lastRound.source ?? null });
  assert.equal(company.earlierRounds.length, (was.earlierRounds ?? []).length + 1);
  assert.equal(raisedInLastYear(doc).totalUsd, raisedInLastYear(dataset).totalUsd + 50000000, 'the 12-month total rose by the new round');
  assert.ok(notes.join('\n').includes(`${was.lastRound.series} of ${was.lastRound.date} moved into the funding history`));
  assert.match(notes.join('\n'), /Total raised still says/);
});
test('a new round typed without a source is manual and locked, like any figure', () => {
  const { company, errors } = saveNewRound('hark', { ...roundD, 'lastRound.confidence': 'undisclosed', 'lastRound.source.url': '', 'lastRound.source.publisher': '', 'lastRound.source.date': '' });
  assert.equal(company.lastRound.confidence, 'manual');
  assert.ok(company.locked.includes('lastRound.amountUsd'));
  assert.deepEqual(errors, []);
});
test('the old round keeps its locks in the funding history', () => {
  // Ohai's seed is the owner's own figure, locked on lastRound.
  const { company, notes, errors } = saveNewRound('ohai', { ...roundD, 'lastRound.series': 'Series A', 'lastRound.amountUsd': '5000000' });
  assert.deepEqual(errors, []);
  assert.ok(company.locked.includes('earlierRounds'));
  assert.ok(!company.locked.some(p => p.startsWith('lastRound.') && p !== 'lastRound.amountUsd'), 'the old round\'s locks do not land on the new round');
  assert.equal(company.earlierRounds[0].confidence, 'manual');
  assert.match(notes.join('\n'), /now lock the funding history/);
});
test('a correction that turns the round into a later one is refused', () => {
  assert.throws(() => save('hark', roundD), /Record a new round/);
  assert.throws(() => save('hark', { 'lastRound.date': '2026-12-09', 'lastRound.amountUsd': '50000000', 'lastRound.source.url': 'https://news.example/x' }), /new round/);
  // Correcting the date alone, or the size alone, is still a correction.
  assert.deepEqual(save('hark', { 'lastRound.date': '2026-05-22' }).errors, []);
  assert.equal(save('hark', { 'lastRound.date': '2026-05-22' }).company.earlierRounds.length, dataset.companies.find(c => c.id === 'hark').earlierRounds.length);
});
test('a round with no date cannot move into the funding history', () => {
  const doc = structuredClone(dataset);
  const c = doc.companies.find(x => x.id === 'hark');
  c.lastRound.date = null;
  assert.throws(() => applyEdits(doc, { id: 'hark', values: {}, locked: c.locked, newRound: true }, { today: TODAY }), /has no date/);
});
test('a save that lowers the rounds on record says so', () => {
  const { notes } = save('hark', { 'lastRound.amountUsd': '70000000', 'lastRound.source.url': 'https://news.example/hark-fix' });
  assert.match(notes.join('\n'), /add up to .*less than/);
});
