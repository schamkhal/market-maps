import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cleanUrl, urlKey, siteOf, hasTracking, volatility, ledgerProblems, ledgerEntry, parseLedger, readings,
  sourcesProblems, blockedProblems, blockedSite, guessKind, seedCompany, seedSources,
  pageText, normalize, hashText, factFound, feedLinks, feedItems,
  parseRobots, robotsAllows, robotsDelay, watchRecord, watchConfirmed, watchConfirmations, checkResearch, QUOTE_MAX,
  appendLedgerBatch, sameFinding, addCheck, checkProblem,
} from './research.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const entry = (over = {}) => ({
  read: '2026-12-07', market: 'test-map', company: 'acme', field: 'axes.autonomy', result: 'confirms',
  claim: 'Acme Agent 2 books travel without approval', quote: 'Acme Agent 2 books trips on its own', url: 'https://acme.test/agent', ...over,
});

test('links: tracking parameters and fragments go; one key per page', () => {
  assert.equal(cleanUrl('https://acme.test/a?utm_source=x&id=3&fbclid=y#top'), 'https://acme.test/a?id=3');
  assert.ok(hasTracking('https://acme.test/?utm_medium=email'));
  assert.equal(urlKey('https://www.acme.test/blog/'), urlKey('http://acme.test/blog?utm_campaign=z'));
  assert.equal(siteOf('https://news.acme.co.uk/x'), 'acme.co.uk');
  assert.equal(siteOf('https://blog.worldlabs.ai/post'), 'worldlabs.ai');
});

test('stable facts are founders, dates founded and past rounds; everything else is volatile', () => {
  for (const field of ['founded', 'founders', 'hq', 'lastRound.amountUsd', 'earlierRounds']) assert.equal(volatility(field), 'stable', field);
  for (const field of ['axes.autonomy', 'traction', 'class', 'metrics.totalRaisedUsd', null]) assert.equal(volatility(field), 'volatile', String(field));
});

test('a ledger entry carries a date, the page, a short quote and a result', () => {
  assert.deepEqual(ledgerProblems(entry(), { now: '2026-12-07' }), []);
  assert.match(ledgerProblems(entry({ quote: undefined }), { now: '2026-12-07' }).join(), /quote is required/);
  assert.match(ledgerProblems(entry({ quote: 'x'.repeat(QUOTE_MAX + 1) }), { now: '2026-12-07' }).join(), /longer than 200/);
  assert.match(ledgerProblems(entry({ read: '2026-12-08' }), { now: '2026-12-07' }).join(), /in the future/);
  assert.match(ledgerProblems(entry({ url: 'https://acme.test/?utm_source=x' }), { now: '2026-12-07' }).join(), /tracking/);
  assert.match(ledgerProblems(entry({ result: 'maybe' }), { now: '2026-12-07' }).join(), /result must be one of/);
  assert.match(ledgerProblems(entry({ colour: 'red' }), { now: '2026-12-07' }).join(), /unknown field "colour"/);
  // A blocked page has no quote to give.
  assert.deepEqual(ledgerProblems(entry({ result: 'blocked', quote: undefined }), { now: '2026-12-07' }), []);
  // Entries are cleaned before they are written: tracking stripped, spaces collapsed, keys in order.
  const clean = ledgerEntry({ ...entry(), url: 'https://acme.test/agent?utm_source=x', quote: '  Acme   Agent 2 ' }, { now: '2026-12-07' });
  assert.equal(clean.url, 'https://acme.test/agent');
  assert.equal(clean.quote, 'Acme Agent 2');
  assert.deepEqual(Object.keys(clean).slice(0, 3), ['read', 'time', 'market'], 'an entry for today records when it was written');
  assert.throws(() => ledgerEntry({ ...entry(), claim: '' }, { now: '2026-12-07' }), /claim is required/);
});

test('the ledger is read line by line, and each page keeps the quotes of its newest reading', () => {
  const text = [JSON.stringify(entry({ read: '2026-11-01', quote: 'old words' })), '', '{bad', JSON.stringify(entry()), JSON.stringify(entry({ field: 'traction', quote: 'used by 40 labs' }))].join('\n');
  const { entries, errors } = parseLedger(text, 'research/ledger/2026-12.jsonl');
  assert.equal(entries.length, 3);
  assert.equal(errors.length, 1);
  assert.match(errors[0].at, /2026-12\.jsonl:3/);
  const latest = readings(entries).get(urlKey('https://acme.test/agent'));
  assert.equal(latest.read, '2026-12-07');
  assert.deepEqual(latest.quotes, ['Acme Agent 2 books trips on its own', 'used by 40 labs']);
});

const market = { market: { id: 'test-map', asOf: '2026-12-07' }, companies: [{
  id: 'acme', website: 'https://www.acme.test',
  checks: [{ url: 'https://acme.test/blog/agent-2-launch', date: '2026-12-01' }, { url: 'https://other.test/acme', date: '2026-12-01' }],
  news: [{ url: 'https://acme.test/news/series-a?utm_source=x' }],
  lastRound: { source: { url: 'https://techcrunch.test/acme' } },
}] };

test('seeding lists first-party pages the data already links to, and the index they sit in', () => {
  assert.equal(guessKind('https://acme.test/'), 'home');
  assert.equal(guessKind('https://acme.test/blog'), 'blog');
  assert.equal(guessKind('https://acme.test/news/series-a'), 'article');
  assert.equal(guessKind('https://docs.acme.test/start'), 'docs');
  assert.equal(guessKind('https://acme.test/pricing'), 'pricing');
  assert.equal(guessKind('https://acme.test/feed.xml'), 'rss');
  assert.equal(guessKind('https://acme.test/agent'), 'product');
  const pages = seedCompany(market.companies[0]);
  assert.deepEqual(pages.map(p => p.url).sort(), [
    'https://acme.test/blog', 'https://acme.test/blog/agent-2-launch', 'https://acme.test/news', 'https://acme.test/news/series-a', 'https://www.acme.test/',
  ]);
  // Seeding again adds nothing and never drops or rewrites what an editor set.
  const first = seedSources(market).registry;
  first.companies.acme.pages[0].kind = 'other';
  const again = seedSources(market, first);
  assert.equal(again.added, 0);
  assert.equal(again.registry.companies.acme.pages[0].kind, 'other');
  // Feeds the watch found are added.
  const withFeed = seedSources(market, first, { watch: { pages: { x: { company: 'acme', feeds: ['https://acme.test/blog/rss.xml'] } } } });
  assert.equal(withFeed.added, 1);
  assert.equal(withFeed.registry.companies.acme.pages.at(-1).kind, 'rss');
});

test('the source list and the blocked list are checked', () => {
  const blocked = { sites: [{ host: 'businesswire.com', reason: '403' }] };
  const ok = { market: 'test-map', companies: { acme: { pages: [{ url: 'https://acme.test/', kind: 'home' }] } } };
  assert.deepEqual(sourcesProblems(ok, market, blocked), { errors: [], warnings: [] });
  const bad = { market: 'test-map', companies: {
    acme: { pages: [{ url: 'https://acme.test/', kind: 'home' }, { url: 'https://www.acme.test', kind: 'wiki' }, { url: 'https://www.businesswire.com/news/acme', kind: 'article' }] },
    gone: { pages: [] },
  } };
  const result = sourcesProblems(bad, market, blocked);
  assert.match(result.errors.map(e => e.msg).join(' | '), /kind must be one of.*listed twice/);
  assert.match(result.warnings.map(w => w.msg).join(' | '), /blocked list.*did it leave/);
  assert.equal(blockedSite('https://www.businesswire.com/x', blocked).host, 'businesswire.com');
  assert.equal(blockedSite('https://acme.test/', blocked), null);
  assert.equal(blockedProblems(blocked).length, 0);
  assert.equal(blockedProblems({ sites: [{ host: 'https://x.com', reason: '' }] }).length, 2);
  // Quotes the watch looks for come from the ledger; a page lists none of its own.
  const withFacts = { market: 'test-map', companies: { acme: { pages: [{ url: 'https://acme.test/', kind: 'home', facts: ['Acme'] }] } } };
  assert.match(sourcesProblems(withFacts, market, blocked).errors[0].msg, /unknown field "facts"/);
});

test('page text: no markup, scripts or styles; case, quotes and spacing do not count as change', () => {
  const html = '<html><head><style>p{}</style><script>var x = "<p>";</script></head><body><h1>Acme&nbsp;Agent&nbsp;2</h1><!-- note --><p>It&rsquo;s  live &mdash; for all.</p></body></html>';
  assert.equal(pageText(html), 'Acme Agent 2 It’s live — for all.');
  assert.equal(hashText('It’s LIVE  now'), hashText("it's live now"));
  assert.notEqual(hashText('$20 a month'), hashText('$25 a month'));
  const text = normalize(pageText(html));
  assert.ok(factFound('It’s live — for all', text));
  assert.ok(factFound('Acme Agent 2 … for all', text));
  assert.ok(!factFound('in beta', text));
  assert.ok(!factFound('', text));
});

test('feeds are found on a page and read item by item', () => {
  const html = '<link rel="alternate" type="application/rss+xml" href="/blog/rss.xml?utm_source=x"><link rel="stylesheet" href="/a.css">';
  assert.deepEqual(feedLinks(html, 'https://acme.test/blog'), ['https://acme.test/blog/rss.xml']);
  const rss = '<rss><channel><item><title><![CDATA[Agent 2 &amp; more]]></title><link>https://acme.test/blog/agent-2</link><pubDate>Mon, 30 Nov 2026 10:00:00 GMT</pubDate></item></channel></rss>';
  assert.deepEqual(feedItems(rss), [{ title: 'Agent 2 & more', link: 'https://acme.test/blog/agent-2', date: '2026-11-30' }]);
  const atom = '<feed><entry><title>Funding</title><link rel="alternate" href="https://acme.test/news/a"/><updated>2026-12-01T00:00:00Z</updated></entry></feed>';
  assert.deepEqual(feedItems(atom), [{ title: 'Funding', link: 'https://acme.test/news/a', date: '2026-12-01' }]);
});

test('robots.txt: the agent\'s own group, else *; longest rule wins; crawl-delay kept', () => {
  const groups = parseRobots('User-agent: *\nDisallow: /private\nAllow: /private/press\nCrawl-delay: 4\n\nUser-agent: GPTBot\nUser-agent: CCBot\nDisallow: /\n');
  assert.ok(robotsAllows(groups, 'source-watch', '/blog'));
  assert.ok(!robotsAllows(groups, 'source-watch', '/private/team'));
  assert.ok(robotsAllows(groups, 'source-watch', '/private/press/x'));
  assert.ok(!robotsAllows(groups, 'gptbot', '/blog'));
  assert.equal(robotsDelay(groups, 'source-watch'), 4);
  assert.ok(!robotsAllows(parseRobots('User-agent: source-watch\nDisallow: /\n'), 'source-watch', '/'));
  assert.ok(!robotsAllows(parseRobots('User-agent: *\nDisallow: /*.pdf$\n'), 'source-watch', '/files/deck.pdf'));
  assert.ok(robotsAllows(parseRobots('User-agent: *\nDisallow:\n'), 'source-watch', '/anything'));
});

const page = text => ({ http: 200, text: `${text} ${'filler words '.repeat(60)}` });

test('a page counts as unchanged only if it was read since it last changed and its quotes are still on it', () => {
  const quote = 'Acme Agent 2 books trips on its own';
  const reading = { read: '2026-12-01', quotes: [quote] };
  // First sight, read before: no earlier copy to compare with.
  const first = watchRecord({ fetched: page(quote), reading, kind: 'product', date: '2026-12-07' });
  assert.equal(first.status, 'new');
  assert.equal(first.text, undefined, 'no page text is kept');
  // Read again the same day: the quote is there, so the next run with no change is unchanged.
  const read = { read: '2026-12-07', quotes: [quote] };
  const second = watchRecord({ previous: first, fetched: page(quote), reading: read, kind: 'product', date: '2026-12-14' });
  assert.equal(second.status, 'unchanged');
  assert.deepEqual(second.facts, [1, 1]);
  // The page changes: read it. Two runs later it is still changed, because nobody has read it.
  const changed = watchRecord({ previous: second, fetched: page(`${quote} now in 40 countries`), reading: read, kind: 'product', date: '2026-12-21' });
  assert.equal(changed.status, 'changed');
  const still = watchRecord({ previous: changed, fetched: page(`${quote} now in 40 countries`), reading: read, kind: 'product', date: '2026-12-28' });
  assert.equal(still.status, 'changed');
  // The quote is gone: read it.
  assert.equal(watchRecord({ previous: second, fetched: page('Agent 2 is retired'), reading: read, kind: 'product', date: '2026-12-21' }).status, 'fact-missing');
  // Nothing recorded for this page yet.
  assert.equal(watchRecord({ fetched: page(quote), reading: null, kind: 'product', date: '2026-12-07' }).status, 'unanchored');
  // Blank, blocked and broken pages go to a reader.
  assert.equal(watchRecord({ fetched: { http: 200, text: 'Loading…' }, reading: read, kind: 'home', date: '2026-12-07' }).status, 'thin');
  const refused = watchRecord({ previous: second, fetched: { http: 403, blocked: 'HTTP 403' }, reading: read, kind: 'home', date: '2026-12-21' });
  assert.equal(refused.status, 'blocked');
  assert.equal(refused.hash, second.hash, 'a refusal keeps the last copy\'s hash');
  assert.equal(watchRecord({ fetched: { error: 'timed out' }, kind: 'home', date: '2026-12-07' }).status, 'error');
});

test('G4: a page that changes later on the day it was read is not taken as read', () => {
  const quote = 'Agent 2 is available in 30 countries';
  const page = text => ({ http: 200, text: `${text} `.repeat(40) });
  const first = watchRecord({ fetched: page(quote), reading: null, kind: 'product', date: '2026-12-07', time: '2026-12-07T09:00:00.000Z' });
  assert.equal(first.changedAt, undefined, 'a page seen for the first time has not changed');
  // The page changes at 15:00 on the 14th.
  const changed = watchRecord({ previous: first, fetched: page(`${quote} and in 40 more`), reading: { read: '2026-12-07', time: null, quotes: [quote] }, kind: 'product', date: '2026-12-14', time: '2026-12-14T15:00:00.000Z' });
  assert.equal(changed.changedAt, '2026-12-14T15:00:00.000Z');
  // Read at 10:00 that day, before the change: still to read.
  const morning = { read: '2026-12-14', time: '2026-12-14T10:00:00.000Z', quotes: [quote] };
  assert.equal(watchRecord({ previous: changed, fetched: page(`${quote} and in 40 more`), reading: morning, kind: 'product', date: '2026-12-21', time: '2026-12-21T09:00:00.000Z' }).status, 'changed');
  // A same-day reading with no time cannot tell, so it is not taken as read.
  assert.equal(watchRecord({ previous: changed, fetched: page(`${quote} and in 40 more`), reading: { ...morning, time: null }, kind: 'product', date: '2026-12-21' }).status, 'changed');
  // Read at 16:00, after the change: unchanged.
  const evening = { ...morning, time: '2026-12-14T16:00:00.000Z' };
  const later = watchRecord({ previous: changed, fetched: page(`${quote} and in 40 more`), reading: evening, kind: 'product', date: '2026-12-21', time: '2026-12-21T09:00:00.000Z' });
  assert.equal(later.status, 'unchanged');
  assert.equal(later.changedAt, changed.changedAt, 'the moment of the change is kept while the page stays the same');
});

test('ledger entries for today record when they were written; entries for past days do not', () => {
  const input = { market: 'm', company: 'c', result: 'confirms', claim: 'x', quote: 'x', url: 'https://c.test/' };
  assert.equal(ledgerEntry(input, { now: '2026-12-13', time: '2026-12-13T15:04:05.000Z' }).time, '2026-12-13T15:04:05.000Z');
  assert.equal(ledgerEntry({ ...input, read: '2026-12-10' }, { now: '2026-12-13' }).time, undefined);
  assert.deepEqual(ledgerProblems({ ...input, read: '2026-12-13', time: 'yesterday' }, { now: '2026-12-13' }), ['time must be an ISO time in UTC, such as 2026-12-13T15:04:05Z']);
  const [reading] = readings([{ ...input, read: '2026-12-13', time: '2026-12-13T09:00:00Z' }, { ...input, read: '2026-12-13', time: '2026-12-13T11:00:00Z', quote: 'y' }]).values();
  assert.equal(reading.time, '2026-12-13T11:00:00Z', 'the latest reading that day');
});

test('the watch speaks for a company only when every listed page was unchanged in a recent run', () => {
  const registry = { companies: { acme: { pages: [{ url: 'https://acme.test/', kind: 'home' }, { url: 'https://acme.test/x', kind: 'product', watch: false }] }, beta: { pages: [{ url: 'https://beta.test/', kind: 'home' }] } } };
  const state = { runs: [{ date: '2026-12-06' }], pages: {
    [urlKey('https://acme.test/')]: { status: 'unchanged', checked: '2026-12-06' },
    [urlKey('https://beta.test/')]: { status: 'thin', checked: '2026-12-06' },
  } };
  assert.equal(watchConfirmed({ registry, state, companyId: 'acme', asOf: '2026-12-07' }), '2026-12-06');
  assert.equal(watchConfirmed({ registry, state, companyId: 'beta', asOf: '2026-12-07' }), null);
  assert.equal(watchConfirmed({ registry, state, companyId: 'acme', asOf: '2026-12-20' }), null, 'a run more than 7 days from the snapshot says nothing');
  assert.equal(watchConfirmed({ registry, state, companyId: 'nobody', asOf: '2026-12-07' }), null);
  const doc = { market: { id: 'test-map', asOf: '2026-12-07' }, companies: [{ id: 'acme' }, { id: 'beta' }] };
  assert.deepEqual(watchConfirmations({ sources: { 'test-map': registry }, watch: { 'test-map': state } }, doc), { acme: '2026-12-06' });
});

test('research files name real maps and companies', () => {
  const doc = { market: { id: 'test-map', judgedExcluded: [{ name: 'Gone Inc' }] }, companies: [{ id: 'acme' }] };
  const research = {
    errors: [], blocked: { sites: [] }, sources: { 'other-map': { market: 'other-map', companies: {} } }, watch: {},
    ledger: { errors: [], entries: [entry({ at: 'l:1' }), entry({ company: 'Gone Inc', at: 'l:2' }), entry({ company: 'zeta', at: 'l:3' }), entry({ market: 'nope', at: 'l:4' })] },
  };
  const { errors, warnings } = checkResearch(research, [doc]);
  assert.deepEqual(errors.map(e => e.at), ['research/sources/other-map.json', 'l:4']);
  assert.deepEqual(warnings.map(w => w.at), ['l:3']);
});

test('G9: a batch is written whole or not at all, and a finding already recorded is skipped', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ledger-'));
  const file = path.join(root, 'research/ledger/2026-12.jsonl');
  const opts = { now: '2026-12-07', time: '2026-12-07T10:00:00Z' };
  const good = entry(), bad = entry({ company: 'beta', quote: '' });
  assert.throws(() => appendLedgerBatch(root, [good, bad], opts), /nothing written:\n  entry 2: quote is required/);
  assert.equal(fs.existsSync(file), false, 'the valid first entry was not written either');
  const first = appendLedgerBatch(root, [good, entry({ company: 'beta' })], opts);
  assert.equal(first.written.length, 2);
  const existing = parseLedger(fs.readFileSync(file, 'utf8')).entries;
  const again = appendLedgerBatch(root, [good, entry({ company: 'beta' }), entry({ company: 'gamma' })], { ...opts, time: '2026-12-07T11:00:00Z', existing });
  assert.deepEqual(again.written.map(w => w.entry.company), ['gamma'], 'a later time does not make a finding new');
  assert.equal(again.skipped.length, 2);
  assert.equal(fs.readFileSync(file, 'utf8').trim().split('\n').length, 3);
  assert.equal(appendLedgerBatch(root, [entry({ company: 'delta' }), entry({ company: 'delta' })], { ...opts, existing: [] }).written.length, 1, 'a repeat inside the batch is skipped too');
  assert.equal(sameFinding(entry(), entry({ claim: 'Something else' })), false);
});

test('G8: one reading can be recorded as a finding and as a check, which moves lastVerified', () => {
  const doc = { market: { id: 'test-map', asOf: '2026-12-07' }, companies: [{ id: 'acme', checks: [{ title: 'Old', url: 'https://acme.test/old', publisher: 'Acme', date: '2026-11-01' }], lastVerified: '2026-11-01' }] };
  const read = ledgerEntry(entry({ publisher: 'Acme' }), { now: '2026-12-07' });
  assert.deepEqual(addCheck(doc, read, 'Acme Agent 2 page: books trips on its own'), { added: true, lastVerified: '2026-12-07' });
  assert.deepEqual(doc.companies[0].checks.at(-1), { title: 'Acme Agent 2 page: books trips on its own', url: 'https://acme.test/agent', publisher: 'Acme', date: '2026-12-07' });
  assert.equal(addCheck(doc, read, 'Same visit').added, false, 'the same page on the same day is one check');
  assert.equal(doc.companies[0].checks.length, 2);
  assert.match(checkProblem(doc, { ...read, publisher: undefined }), /publisher/);
  assert.match(checkProblem(doc, { ...read, company: 'zeta' }), /not a company/);
  assert.match(checkProblem(doc, { ...read, read: '2026-12-08' }), /after the map's date/);
});
