import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseModule, bundle, contentHash } from './bundle.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = file => fs.readFileSync(path.join(ROOT, 'templates', file), 'utf8');
// The modules the map page's script is built from (scripts/lib/site.mjs).
const PAGE = ['map-model.mjs', 'label-layout.mjs', 'profile.mjs', 'map.js'];
const LIBRARIES = ['map-model.mjs', 'label-layout.mjs', 'profile.mjs', 'site-search.mjs'];

test('the joiner finds the same exports Node finds', async () => {
  for (const file of LIBRARIES) {
    const ours = parseModule(file, read(file)).exports.sort();
    const node = Object.keys(await import(path.join(ROOT, 'templates', file))).sort();
    assert.deepEqual(ours, node, file);
  }
});

// Names a module declares at its top level: the ones another module could mean.
const topLevel = source => {
  const names = new Set();
  for (const m of source.matchAll(/^(?:export\s+)?(?:async\s+)?(?:const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)/gm)) names.add(m[1]);
  for (const m of source.matchAll(/^export\s+(?:const|let|var)\s[^\n]*/gm)) for (const n of m[0].matchAll(/,\s*([A-Za-z_$][\w$]*)\s*=/g)) names.add(n[1]);
  return names;
};
const escape = name => name.replace(/\$/g, '\\$');
const declares = (source, name) => new RegExp(`\\b(?:const|let|var|function|class)\\s+${escape(name)}\\b|[({,]\\s*${escape(name)}\\s*(?:[,)}=]|=>)`).test(source);

// The code of a module with comments, quoted text and regular expressions
// blanked out, keeping the code inside template literals (${…}). Enough to
// tell a reference to a name from the same word in a comment or a string.
function codeOnly(source) {
  let out = '', i = 0, last = '';
  const stack = []; // open template literals, each with the brace depth of its current ${…}
  const regexCanStart = () => !last || /[(,=:[!&|?{};+\-*%<>~^]$/.test(last) || /\b(return|typeof|case|in|of|delete|void|throw|new)$/.test(last);
  while (i < source.length) {
    const ch = source[i], next = source[i + 1];
    if (ch === '/' && next === '/') { while (i < source.length && source[i] !== '\n') i++; continue; }
    if (ch === '/' && next === '*') { const end = source.indexOf('*/', i + 2); i = end < 0 ? source.length : end + 2; out += ' '; continue; }
    if (ch === '\'' || ch === '"') { i++; while (i < source.length && source[i] !== ch) i += source[i] === '\\' ? 2 : 1; i++; out += "''"; last = "'"; continue; }
    if (ch === '/' && regexCanStart()) {
      i++; let inClass = false;
      while (i < source.length && (inClass || source[i] !== '/')) { if (source[i] === '\\') i++; else if (source[i] === '[') inClass = true; else if (source[i] === ']') inClass = false; i++; }
      i++; while (/[a-z]/i.test(source[i] ?? '')) i++;
      out += '/r/'; last = '/'; continue;
    }
    if (ch === '`' || (ch === '}' && stack.length && stack.at(-1) === 0)) {
      // Template text, up to its end or the next ${.
      if (ch === '}') stack.pop();
      i++;
      while (i < source.length && source[i] !== '`' && !(source[i] === '$' && source[i + 1] === '{')) i += source[i] === '\\' ? 2 : 1;
      if (source[i] === '`') { i++; out += '``'; last = '`'; } else { i += 2; stack.push(0); out += '`${'; last = '{'; }
      continue;
    }
    if (stack.length && ch === '{') stack[stack.length - 1]++;
    if (stack.length && ch === '}') stack[stack.length - 1]--;
    out += ch; if (!/\s/.test(ch)) last = (/[\w$]/.test(ch) && /[\w$]$/.test(last) ? last : '') + ch;
    i++;
  }
  return out;
}

test('every name a page module takes from another module is imported', () => {
  const parsed = Object.fromEntries(PAGE.map(file => [file, parseModule(file, read(file))]));
  for (const file of PAGE) {
    const { imports, body } = parsed[file];
    const imported = new Set(imports.flatMap(i => i.bindings.map(b => b.local)));
    // Comments and strings may name anything; property names (.x, { x: … }) are not references.
    const code = codeOnly(body);
    // map.js runs the page; the others are libraries it and they import from.
    for (const other of PAGE.filter(f => f !== file && f !== 'map.js')) {
      for (const name of topLevel(read(other))) {
        if (imported.has(name) || declares(code, name)) continue;
        const used = new RegExp(`(^|[^.\\w$])${escape(name)}(?![\\w$])(?!\\s*:(?!:))`).test(code);
        assert.ok(!used, `${file} uses ${name} from ${other} without importing it`);
      }
    }
  }
});

test('the page modules run in their own scopes, in the order they import each other', () => {
  const probe = `import { CATEGORIES } from './map-model.mjs';
import { placeLabels, viewNodes } from './label-layout.mjs';
import { renderProfile } from './profile.mjs';
result.push(typeof CATEGORIES, typeof placeLabels, typeof viewNodes, typeof renderProfile);`;
  const script = bundle({ 'map-model.mjs': read('map-model.mjs'), 'label-layout.mjs': read('label-layout.mjs'), 'profile.mjs': read('profile.mjs'), 'probe.js': probe }, 'probe.js');
  const result = [];
  new Function('result', script)(result);
  assert.deepEqual(result, ['object', 'function', 'function', 'function']);
  assert.ok(script.indexOf('// map-model.mjs') < script.indexOf('// label-layout.mjs'), 'a module runs after the modules it imports');
  assert.doesNotMatch(script, /^\s*(import|export)\s/m, 'a classic script');
});

test('the reference check reads code, not comments or text', () => {
  const code = codeOnly("a(1); // b\n/* c */ d('e', \"f\") + `g ${h(`i ${j}`)} k` / l / m; n = /o['\"]p/g.test(q);");
  assert.deepEqual(code.match(/[a-z]+/g), ['a', 'd', 'h', 'j', 'l', 'm', 'n', 'r', 'test', 'q']);
});

test('the joiner stops the build on anything it cannot join safely', () => {
  const a = "export const A = 1, B = 2;\nexport function f() { return A + B; }\n";
  const one = (entry, more = {}) => bundle({ 'a.mjs': a, ...more, 'main.js': entry }, 'main.js');
  assert.doesNotThrow(() => one("import { A, B as b, f } from './a.mjs';\nconsole.log(A, b, f());"));
  assert.throws(() => one("import { C } from './a.mjs';"), /imports C, which a\.mjs does not export/);
  assert.throws(() => one("import { A } from './missing.mjs';"), /not one of the joined modules/);
  assert.throws(() => one("import fs from 'node:fs';"), /form the joiner does not read/);
  assert.throws(() => one("import { A } from 'some-package';"), /only sibling modules/);
  assert.throws(() => one("export default 1;"), /export in a form/);
  assert.throws(() => one("const x = 1;\nexport { x };"), /export in a form/);
  assert.throws(() => one("const m = await import('./a.mjs');"), /dynamic import/);
  assert.throws(() => bundle({ 'x.mjs': "import { Y } from './y.mjs';\nexport const X = 1;", 'y.mjs': "import { X } from './x.mjs';\nexport const Y = 1;", 'main.js': "import { X } from './x.mjs';" }, 'main.js'), /import cycle/);
  assert.deepEqual(parseModule('a.mjs', "export const A = f(1, 2), B = [3, 4], C = { d: 5, e: 6 };\nexport let G = 'x,y', H = 1;").exports, ['A', 'B', 'C', 'G', 'H']);
});

test('a content hash changes with the content and nothing else', () => {
  assert.equal(contentHash('a'), contentHash('a'));
  assert.notEqual(contentHash('a'), contentHash('b'));
  assert.match(contentHash('a'), /^[0-9a-f]{10}$/);
});
