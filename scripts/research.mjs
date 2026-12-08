#!/usr/bin/env node
/**
 * The research ledger and the source list (scripts/lib/research.mjs).
 *
 *   npm run research -- add --market M --company ID --result R --claim "…" --url U --quote "…"
 *                           [--field axes.autonomy] [--value V] [--publisher P] [--by WHO] [--read YYYY-MM-DD]
 *   npm run research -- add -                 one JSON entry per line on stdin
 *   npm run research -- ledger <map> [id] [--since YYYY-MM-DD]
 *   npm run research -- sources <map> [id]
 *   npm run research -- sources-seed [map]    add first-party pages the data already links to
 *   npm run research -- check                 validate the research files (npm run validate does too)
 *
 * result is one of: confirms (the map's fact holds), updates (the fact changed
 * and the map was changed), new (a fact the map did not have), contradicts (the
 * page disagrees with the map; not yet resolved), blocked (the page refused
 * automated reading; no quote). A quote is the page's own words, at most 200
 * characters: enough to find the fact again, never a copy of the page.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { appendLedger, loadResearch, checkResearch, seedSources, urlKey, RESEARCH_DIR } from './lib/research.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const [command, ...rest] = argv;
const options = {}, positional = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) options[rest[i].slice(2)] = rest[i + 1]?.startsWith('--') || rest[i + 1] == null ? true : rest[++i];
  else positional.push(rest[i]);
}
const docs = fs.readdirSync(path.join(ROOT, 'data/markets')).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/markets', f), 'utf8')));
const docOf = id => {
  const doc = docs.find(d => d.market.id === id);
  if (!doc) throw new Error(`map "${id}" not found; maps: ${docs.map(d => d.market.id).join(', ')}`);
  return doc;
};
const usage = () => fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \* ?/gm, '').trim();

try {
  if (command === 'add') {
    const inputs = positional[0] === '-'
      ? fs.readFileSync(0, 'utf8').split('\n').filter(line => line.trim()).map(line => JSON.parse(line))
      : [options];
    for (const input of inputs) {
      docOf(input.market);
      if (!docOf(input.market).companies.some(c => c.id === input.company)) console.warn(`  note: "${input.company}" is not a company on ${input.market}`);
      const { file, entry } = appendLedger(ROOT, input);
      console.log(`+ ${path.relative(ROOT, file)}: ${entry.company} ${entry.result}${entry.field ? ` ${entry.field}` : ''}`);
    }
  } else if (command === 'ledger') {
    const [map, id] = positional;
    docOf(map);
    const entries = loadResearch(ROOT).ledger.entries
      .filter(e => e.market === map && (!id || e.company === id) && (!options.since || e.read >= options.since))
      .sort((a, b) => a.company.localeCompare(b.company) || b.read.localeCompare(a.read));
    for (const e of entries) console.log(`${e.read} ${e.company} ${e.result}${e.field ? ` ${e.field}` : ''}: ${e.claim}${e.quote ? `\n    "${e.quote}"` : ''}\n    ${e.url}`);
    if (!entries.length) console.log('no entries');
  } else if (command === 'sources') {
    const [map, id] = positional;
    docOf(map);
    const research = loadResearch(ROOT);
    const companies = research.sources[map]?.companies ?? {};
    const state = research.watch[map]?.pages ?? {};
    for (const [cid, entry] of Object.entries(companies)) {
      if (id && cid !== id) continue;
      console.log(cid);
      for (const page of entry.pages) console.log(`  ${page.kind.padEnd(8)} ${(state[urlKey(page.url)]?.status ?? (page.watch === false ? 'off' : '-')).padEnd(12)} ${page.url}`);
    }
  } else if (command === 'sources-seed') {
    const research = loadResearch(ROOT);
    const dir = path.join(ROOT, RESEARCH_DIR, 'sources');
    fs.mkdirSync(dir, { recursive: true });
    for (const doc of positional[0] ? [docOf(positional[0])] : docs) {
      const { registry, added } = seedSources(doc, research.sources[doc.market.id], { watch: research.watch[doc.market.id] });
      fs.writeFileSync(path.join(dir, `${doc.market.id}.json`), JSON.stringify(registry, null, 2) + '\n');
      const pages = Object.values(registry.companies).reduce((n, c) => n + c.pages.length, 0);
      console.log(`${doc.market.id}: ${added} page${added === 1 ? '' : 's'} added, ${pages} listed`);
    }
  } else if (command === 'check') {
    const research = loadResearch(ROOT);
    const { errors, warnings } = checkResearch(research, docs);
    for (const w of warnings) console.warn(`  warn  ${w.at}: ${w.msg}`);
    for (const e of errors) console.error(`  ${e.at}: ${e.msg}`);
    console.log(`${research.ledger.entries.length} ledger entries, ${Object.keys(research.sources).length} source lists, ${Object.keys(research.watch).length} watch logs: ${errors.length} errors, ${warnings.length} warnings`);
    if (errors.length) process.exit(1);
  } else {
    console.log(usage());
    process.exit(command ? 1 : 0);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
