import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { anchorsAround, axisOf, companyReport, peersReport, roundsReport, layoutOnce, planReport } from './reports.mjs';
import { raisedInLastYear } from './funding.mjs';
import { totalMoney } from '../../templates/map-model.mjs';
import { urlKey } from './research.mjs';

const MARKETS = new URL('../../data/markets/', import.meta.url);
const maps = fs.readdirSync(MARKETS).filter(f => f.endsWith('.json')).map(f => JSON.parse(fs.readFileSync(new URL(f, MARKETS), 'utf8')));
const map = maps[0];
const company = map.companies.find(c => c.class !== 'platform');

test('a score meets the highest anchor at or below it; the next anchor is the one above', () => {
  const rubric = '0 = none; 25 = some; 50 = half; 75 = most; 100 = all';
  assert.deepEqual([anchorsAround(rubric, 60).met.score, anchorsAround(rubric, 60).next.score], [50, 75]);
  assert.deepEqual([anchorsAround(rubric, 75).met.score, anchorsAround(rubric, 75).next.score], [75, 100]);
  assert.equal(anchorsAround(rubric, 100).next, null);
  assert.equal(axisOf(map, 'x').key, map.market.axes.x.key);
  assert.equal(axisOf(map, map.market.axes.y.key), map.market.axes.y);
  assert.throws(() => axisOf(map, 'nope'), /has no axis/);
});

test('the company report shows each score against its anchors, its evidence and its pages', () => {
  const research = {
    ledger: { entries: [{ read: '2026-12-07', market: map.market.id, company: company.id, result: 'confirms', claim: 'Still shipping', quote: 'now available', url: 'https://x.test/' }] },
    sources: { [map.market.id]: { companies: { [company.id]: { pages: [{ url: 'https://x.test/', kind: 'home' }] } } } },
    watch: { [map.market.id]: { runs: [{ date: '2026-12-07' }], pages: { [urlKey('https://x.test/')]: { status: 'changed', checked: '2026-12-07' } } } },
  };
  const { data, text } = companyReport(map, company.id, research);
  assert.equal(data.scores.length, ['x', 'y', 'yAlt'].filter(k => map.market.axes[k]).length);
  for (const s of data.scores) assert.ok(s.meets.score <= s.score);
  assert.match(text, /"now available"/);
  assert.match(text, /home\s+changed\s+https:\/\/x\.test\//);
  assert.throws(() => companyReport(map, 'nobody'), /is not on/);
});

test('peers are grouped by the anchor they meet, and a score picks its anchor\'s group', () => {
  const axis = map.market.axes.x;
  const all = peersReport(map, 'x').data;
  assert.equal(all.groups.reduce((n, g) => n + g.companies.length, 0), map.companies.length);
  for (const g of all.groups) for (const c of g.companies) assert.equal(anchorsAround(axis.rubric, c.score).met.score, g.anchor);
  const score = company.axes[axis.key].score;
  const one = peersReport(map, axis.key, score).data;
  assert.equal(one.groups.length, 1);
  assert.ok(one.groups[0].companies.some(c => c.id === company.id));
});

test('the rounds report adds up to the hero total, and says why other rounds are left out', () => {
  for (const doc of maps) {
    const { data, text } = roundsReport(doc);
    assert.equal(data.totalUsd, raisedInLastYear(doc).totalUsd);
    assert.ok(text.startsWith(`${doc.market.id}: ${totalMoney(data.totalUsd)} publicly raised`));
    for (const left of data.left) assert.ok(left.reason);
  }
});

test('the layout report counts what a reader would see on a desktop chart', () => {
  const run = layoutOnce(map, { width: 1160, axis: map.market.axes.y.key, size: 'valuation' });
  for (const key of ['hidden', 'outside', 'overlapping', 'labelsOnMarks', 'labelsOverlapping', 'leftOfAxis']) assert.ok(Array.isArray(run[key]), key);
  assert.equal(run.leftOfAxis.length, 0, 'labels never sit left of the y axis');
});

test('the plan asks for a full read past 30 days and lists pages the watch could not clear', () => {
  const [a, b] = map.companies;
  const research = {
    ledger: { entries: [{ read: '2026-12-01', market: map.market.id, company: b.id, field: 'founded', result: 'contradicts', claim: 'Founded 2023, not 2024', quote: 'since 2023', url: 'https://b.test/about' }] },
    sources: { [map.market.id]: { companies: {
      [a.id]: { pages: [{ url: 'https://a.test/', kind: 'home' }] },
      [b.id]: { pages: [{ url: 'https://b.test/', kind: 'home' }, { url: 'https://b.test/blog', kind: 'blog' }] },
    } } },
    watch: { [map.market.id]: { runs: [{ date: '2026-12-07' }], pages: {
      [urlKey('https://a.test/')]: { status: 'unchanged', checked: '2026-12-07' },
      [urlKey('https://b.test/')]: { status: 'unchanged', checked: '2026-12-07' },
      [urlKey('https://b.test/blog')]: { status: 'thin', checked: '2026-12-07' },
    } } },
  };
  const { data, text } = planReport(map, research, { now: '2026-12-07' });
  const plan = id => data.companies.find(c => c.id === id);
  assert.equal(plan(a.id).confirmedOn, '2026-12-07');
  assert.equal(plan(a.id).toRead.length, 0);
  assert.deepEqual(plan(b.id).toRead.map(p => p.status), ['thin']);
  assert.equal(plan(b.id).contradicted[0].field, 'founded');
  assert.match(text, /re-verify founded/);
  assert.match(text, /Watch results are not checks/);
  // A month later everyone is due a full read, whatever the watch says.
  assert.ok(planReport(map, research, { now: '2027-01-30' }).data.companies.every(c => c.fullRead));
});
