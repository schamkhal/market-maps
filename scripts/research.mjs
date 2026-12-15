#!/usr/bin/env node
/**
 * The research ledger and the source list (scripts/lib/research.mjs).
 *
 *   npm run research -- add --market M --company ID --result R --claim "…" --url U --quote "…"
 *                           [--field axes.autonomy] [--value V] [--publisher P] [--by WHO] [--read YYYY-MM-DD]
 *                           [--check "title"]  also record the visit in the company's checks
 *   npm run research -- add -                 one JSON entry per line on stdin ("check": "title" as above);
 *                                             nothing is written unless every entry is valid, and an
 *                                             entry already recorded is skipped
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
import { appendLedgerBatch, addCheck, checkProblem, ledgerEntry, loadResearch, checkResearch, seedSources, urlKey, RESEARCH_DIR } from './lib/research.mjs';
import { writeAtomic } from './lib/admin-guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);
const [command, ...rest] = argv;
const options = {}, positional = [];
for (let i = 0; i < rest.length; i++) {
  if (rest[i].startsWith('--')) options[rest[i].slice(2)] = rest[i + 1]?.startsWith('--') || rest[i + 1] == null ? true : rest[++i];
  else positional.push(rest[i]);
}
const files = fs.readdirSync(path.join(ROOT, 'data/markets')).filter(f => f.endsWith('.json')).sort();
const docs = files.map(f => JSON.parse(fs.readFileSync(path.join(ROOT, 'data/markets', f), 'utf8')));
const fileOf = id => files[docs.findIndex(d => d.market.id === id)];
const docOf = id => {
  const doc = docs.find(d => d.market.id === id);
  if (!doc) throw new Error(`map "${id}" not found; maps: ${docs.map(d => d.market.id).join(', ')}`);
  return doc;
};
const usage = () => fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \* ?/gm, '').trim();

try {
  if (command === 'add') {
    // Everything is checked before anything is written: a bad entry leaves the
    // ledger and the data files as they were.
    const inputs = positional[0] === '-'
      ? fs.readFileSync(0, 'utf8').split('\n').map((line, i) => [line, i]).filter(([line]) => line.trim()).map(([line, i]) => {
          try { return JSON.parse(line); } catch (e) { throw new Error(`nothing written: line ${i + 1} is not JSON — ${e.message}`); }
        })
      : [options];
    const problems = [];
    const plan = inputs.map((input, i) => {
      const { check, ...fields } = input;
      let doc = null;
      try { doc = docOf(fields.market); } catch (e) { problems.push(`entry ${i + 1}: ${e.message}`); }
      if (check != null && check !== false) {
        if (typeof check !== 'string' || !check.trim()) problems.push(`entry ${i + 1}: --check needs the check's title`);
        else if (doc) {
          try {
            const problem = checkProblem(doc, ledgerEntry(fields));
            if (problem) problems.push(`entry ${i + 1}: ${problem}`);
          } catch { /* the ledger's own checks below name it */ }
        }
      }
      if (doc && !doc.companies.some(c => c.id === fields.company)) console.warn(`  note: "${fields.company}" is not a company on ${fields.market}`);
      return { fields, check: typeof check === 'string' ? check : null };
    });
    if (problems.length) throw new Error(`nothing written:\n  ${problems.join('\n  ')}`);
    const { written, skipped } = appendLedgerBatch(ROOT, plan.map(p => p.fields), { existing: loadResearch(ROOT).ledger.entries });
    for (const { file, entry } of written) console.log(`+ ${path.relative(ROOT, file)}: ${entry.company} ${entry.result}${entry.field ? ` ${entry.field}` : ''}`);
    for (const entry of skipped) console.log(`= already recorded: ${entry.company} ${entry.result}${entry.field ? ` ${entry.field}` : ''} (${entry.read})`);
    // The matching checks, one save per map file, read fresh from disk.
    const checks = plan.map(p => ({ ...p, entry: ledgerEntry(p.fields) })).filter(p => p.check);
    for (const market of new Set(checks.map(p => p.entry.market))) {
      const file = path.join(ROOT, 'data/markets', fileOf(market));
      const doc = JSON.parse(fs.readFileSync(file, 'utf8'));
      let changed = false;
      for (const p of checks.filter(p => p.entry.market === market)) {
        const before = p.entry.company && doc.companies.find(c => c.id === p.entry.company)?.lastVerified;
        const { added, lastVerified } = addCheck(doc, p.entry, p.check);
        changed ||= added || before !== lastVerified;
        console.log(`${added ? '+' : '='} ${path.relative(ROOT, file)}: ${p.entry.company} check ${p.entry.read}${added ? '' : ' already recorded'}; lastVerified ${lastVerified}`);
      }
      if (changed) writeAtomic(file, JSON.stringify(doc, null, 2) + '\n');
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
