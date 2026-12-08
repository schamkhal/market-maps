#!/usr/bin/env node
/**
 * Short reports for refreshes and reassessments (scripts/lib/reports.mjs).
 *
 *   npm run report -- company <map> <id>          scores against anchors, evidence, sources
 *   npm run report -- peers <map> <axis> [score]  companies grouped by anchor, with rationales
 *   npm run report -- rounds [map]                rounds in the 12-month total, and those left out
 *   npm run report -- layout [map] [--width N]    hidden labels, overlaps, marks outside the plot
 *   npm run report -- plan <map>                  what a refresh must read
 *
 * Add --json for the data instead of text; --short trims rationales in `peers`.
 * Read-only: nothing is written.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { companyReport, peersReport, roundsReport, layoutReport, planReport } from './lib/reports.mjs';
import { loadResearch } from './lib/research.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = name => { const i = args.indexOf(name); if (i < 0) return null; const value = args[i + 1]; args.splice(i, value && !value.startsWith('--') ? 2 : 1); return value ?? true; };
const json = flag('--json'), short = flag('--short'), width = flag('--width');
const [command, mapArg, ...rest] = args;

const dir = path.join(ROOT, 'data/markets');
const docs = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort()
  .map(f => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')));
const pick = id => {
  if (!id) return docs;
  const found = docs.filter(d => d.market.id === id || d.market.id.startsWith(id));
  if (found.length !== 1) throw new Error(`map "${id}" not found; maps: ${docs.map(d => d.market.id).join(', ')}`);
  return found;
};
const out = reports => {
  if (json) console.log(JSON.stringify(reports.length === 1 ? reports[0].data : reports.map(r => r.data), null, 1));
  else console.log(reports.map(r => r.text).join('\n\n'));
};

try {
  const research = loadResearch(ROOT);
  if (command === 'company') {
    if (!rest[0]) throw new Error('usage: company <map> <id>');
    out([companyReport(pick(mapArg)[0], rest[0], research)]);
  } else if (command === 'peers') {
    if (!rest[0]) throw new Error('usage: peers <map> <axis> [score]');
    out([peersReport(pick(mapArg)[0], rest[0], rest[1] ?? null, { width: short ? 160 : 0 })]);
  } else if (command === 'rounds') {
    out(pick(mapArg).map(roundsReport));
  } else if (command === 'layout') {
    out(pick(mapArg).map(doc => layoutReport(doc, width ? { widths: String(width).split(',').map(Number) } : {})));
  } else if (command === 'plan') {
    if (!mapArg) throw new Error('usage: plan <map>');
    out([planReport(pick(mapArg)[0], research)]);
  } else {
    console.log(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^ \* ?/gm, '').trim());
    process.exit(command ? 1 : 0);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
