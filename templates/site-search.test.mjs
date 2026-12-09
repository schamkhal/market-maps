import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, editDistance, nameScore, rankCompanies } from './site-search.mjs';

const entries = () => [
  { name: 'Black Forest Labs', alt: ['BFL'], id: 'bfl', map: { id: 'world-models' } },
  { name: 'Hiverge', alt: ['the Hive'], id: 'hiverge', map: { id: 'ai-scientists' } },
  { name: 'Halliday', alt: ['Gyges Labs'], id: 'halliday', map: { id: 'ai-wearables' } },
  { name: 'Comet (Perplexity)', alt: ['Comet', 'Perplexity'], id: 'comet', map: { id: 'personal-ai-agents' } },
  { name: 'Kite', alt: ['Kite Chain'], id: 'kite', map: { id: 'agentic-commerce' } },
  { name: 'Ohai.ai', alt: [], id: 'ohai', map: { id: 'personal-ai-agents' } },
  { name: 'DP Technology', alt: ['深势科技'], id: 'dp-technology', map: { id: 'ai-scientists' } },
  { name: 'Lila Sciences', alt: ['LILA'], id: 'lila-sciences', map: { id: 'ai-scientists' } },
  { name: 'LingBot-World (Ant Group)', alt: ['Ant Group'], id: 'lingbot', map: { id: 'world-models' } },
  { name: 'Periodic Labs', alt: [], id: 'periodic-labs', map: { id: 'ai-scientists' } },
];
const top = (query, list = entries()) => rankCompanies(list, query).map(r => r.entry.id);

test('names compare without case, accents or punctuation, in any script', () => {
  assert.equal(normalize('  Périodic   LABS!'), 'periodic labs');
  assert.equal(normalize('Ohai.ai'), 'ohai ai');
  assert.equal(normalize('AT&T'), 'at and t');
  assert.equal(normalize('深势科技'), '深势科技');
});

test('edit distance counts a swap of neighbours as one mistake', () => {
  assert.equal(editDistance('hiverge', 'hiverge'), 0);
  assert.equal(editDistance('hivrege', 'hiverge'), 1);
  assert.equal(editDistance('hivrge', 'hiverge'), 1);
  assert.equal(editDistance('abc', 'xyz', 1), 2, 'stops once past the cap');
});

test('the whole name beats its start, which beats a later word, the initials, a match inside, then a typo', () => {
  const name = normalize('Black Forest Labs');
  const scores = ['black forest labs', 'black', 'forest', 'bfl', 'xforst', 'blakc'].map(q => nameScore(name, normalize(q)));
  // 'xforst' starts with a letter no word starts with, so it is not read as a typo.
  assert.deepEqual(scores.map(s => s > 0), [true, true, true, true, false, true]);
  assert.ok(scores[0] > scores[1] && scores[1] > scores[2] && scores[2] > scores[3] && scores[3] > scores[5]);
  assert.ok(nameScore(name, 'orest') > nameScore(name, 'blakc'), 'a match inside a word beats a typo');
});

test('a company is found by its name as you type it', () => {
  for (const [query, id] of [['h', 'hiverge'], ['hi', 'hiverge'], ['hiv', 'hiverge'], ['hiverge', 'hiverge'], ['HIVERGE', 'hiverge'], ['ohai', 'ohai'], ['periodic', 'periodic-labs'], ['Périodic', 'periodic-labs']]) {
    assert.equal(top(query)[0], id, query);
  }
});

test('other names find the company: a former name, a short name, the company behind a product, a name in another script', () => {
  assert.equal(top('gyges')[0], 'halliday');
  assert.equal(top('perplexity')[0], 'comet');
  assert.equal(top('bfl')[0], 'bfl');
  assert.equal(top('深势')[0], 'dp-technology');
  const [result] = rankCompanies(entries(), 'gyges');
  assert.equal(result.via, 'Gyges Labs', 'says which name matched');
  assert.equal(rankCompanies(entries(), 'hiverge')[0].via, null);
});

test('typos are forgiven in longer queries, never with the wrong first letter', () => {
  assert.equal(top('hivrge')[0], 'hiverge');
  assert.equal(top('perplexty')[0], 'comet');
  assert.equal(top('blakc forest')[0], 'bfl');
  assert.deepEqual(top('ohai'), ['ohai'], '"chai" in Kite Chain is not a typo of "ohai"');
  assert.deepEqual(top('lila'), ['lila-sciences'], 'scattered letters do not count');
  assert.deepEqual(top('zzzz'), []);
  assert.deepEqual(top('   '), []);
});

test('ties go to the shorter name, and at most eight results come back', () => {
  const many = Array.from({ length: 12 }, (_, i) => ({ name: `Agent ${'x'.repeat(12 - i)}`, alt: [], id: `a${i}`, map: { id: 'm' } }));
  const results = rankCompanies(many, 'agent');
  assert.equal(results.length, 8);
  assert.equal(results[0].entry.id, 'a11');
});
