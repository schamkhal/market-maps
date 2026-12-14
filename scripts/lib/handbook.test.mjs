import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { sections, findSection, sectionText } from './handbook.mjs';

const md = `# Title
intro
## Refreshing a map
steps
### Research tooling
tools
\`\`\`
## not a heading
\`\`\`
## Scope of map 04: Robot Training Data
scope
`;

test('sections end at the next heading of the same or a higher level', () => {
  const s = sections(md);
  assert.deepEqual(s.map(h => h.title), ['Title', 'Refreshing a map', 'Research tooling', 'Scope of map 04: Robot Training Data']);
  const refresh = s[1];
  assert.equal(md.split('\n').slice(refresh.start, refresh.end).join('\n').includes('tools'), true);
});

test('headings inside code fences are ignored', () => {
  assert.equal(findSection(md, 'not a heading'), null);
  assert.ok(sectionText(md, 'Research tooling').includes('## not a heading'));
});

test('a title matches exactly, then by its start, then anywhere', () => {
  assert.equal(findSection(md, 'refreshing a map').title, 'Refreshing a map');
  assert.equal(findSection(md, 'Scope of map 04').title, 'Scope of map 04: Robot Training Data');
  assert.equal(findSection(md, 'robot training').title, 'Scope of map 04: Robot Training Data');
  assert.equal(sectionText(md, 'nothing like this'), null);
});

test('every section CLAUDE.md names exists in the README', () => {
  const readme = fs.readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
  const claude = fs.readFileSync(new URL('../../CLAUDE.md', import.meta.url), 'utf8');
  const block = claude.slice(claude.indexOf('## Reading the handbook'));
  const named = [...block.matchAll(/"([^"]+)"/g)].map(m => m[1]).filter(t => !t.includes('<'));
  assert.ok(named.length > 5, 'CLAUDE.md lists handbook sections');
  for (const t of named) assert.ok(findSection(readme, t), `README has no section "${t}"`);
});
