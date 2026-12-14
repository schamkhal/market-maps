/**
 * Joins the page's modules (templates/*.mjs and templates/map.js) into one
 * classic script without merging their scopes. Each module runs in its own
 * function; it sees only what it imports, by name, from the modules it names,
 * and only what it exports leaves it. A classic script, unlike a module
 * script, also loads from file:// (the relative build, opened from disk).
 *
 * The joiner reads only the import and export forms the templates use, and
 * stops the build on anything else rather than guess:
 *
 *   import { a, b as c } from './x.mjs';      (on one line or several)
 *   export const a = …, b = …;                 (names on the statement's first line)
 *   export let | var | function | async function | class a …
 *
 * bundle.test.mjs checks that the names it finds are the names Node finds.
 */
import crypto from 'node:crypto';

const IMPORT = /^import\s*\{([^}]*)\}\s*from\s*(['"])([^'"\n]+)\2\s*;?[ \t]*$/gm;
const DECLARED = /^export\s+(?:async\s+)?(const|let|var|function\*?|class)\s+([A-Za-z_$][\w$]*)(.*)$/gm;

const fail = (name, message) => { throw new Error(`bundle: ${name}: ${message}`); };
const base = specifier => specifier.replace(/^.*\//, '');

/** The parts of one module: its imports, its export names, and its source without the import lines and export keywords. */
export function parseModule(name, source) {
  const imports = [];
  let body = source.replace(IMPORT, (_, list, __, from) => {
    if (!from.startsWith('./')) fail(name, `imports from "${from}"; only sibling modules (./name.mjs) can be joined`);
    const bindings = list.split(',').map(part => part.trim()).filter(Boolean).map(part => {
      const m = /^([A-Za-z_$][\w$]*)(?:\s+as\s+([A-Za-z_$][\w$]*))?$/.exec(part.replace(/\s+/g, ' '));
      if (!m) fail(name, `cannot read the import "${part}"`);
      return { name: m[1], local: m[2] ?? m[1] };
    });
    imports.push({ from: base(from), bindings });
    return '';
  });
  if (/^\s*import[\s{*'"]/m.test(body)) fail(name, 'has an import in a form the joiner does not read');
  if (/\bimport\s*\(/.test(body)) fail(name, 'uses a dynamic import');
  if (/^\s*export\s+(default\b|\*|\{)/m.test(body)) fail(name, 'has an export in a form the joiner does not read');
  const exports = [];
  body = body.replace(DECLARED, (line, kind, first, rest) => {
    exports.push(first);
    // `export const A = 1, B = 2;` — further names on the same line, at the top level of the statement.
    if (/^(const|let|var)$/.test(kind)) {
      let depth = 0, quote = null;
      for (let i = 0; i < rest.length; i++) {
        const ch = rest[i];
        if (quote) { if (ch === '\\') i++; else if (ch === quote) quote = null; continue; }
        if (ch === '"' || ch === "'" || ch === '`') quote = ch;
        else if ('([{'.includes(ch)) depth++;
        else if (')]}'.includes(ch)) depth--;
        else if (ch === ',' && depth === 0) {
          const m = /^\s*([A-Za-z_$][\w$]*)\s*=/.exec(rest.slice(i + 1));
          if (m) exports.push(m[1]);
        }
      }
    }
    return line.replace(/^export\s+/, '');
  });
  if (/^\s*export\b/m.test(body)) fail(name, 'has an export the joiner did not read');
  return { name, imports, exports, body };
}

/**
 * modules: { 'map-model.mjs': source, … }; entry: the module that runs the page.
 * Returns the script's text. Modules run in dependency order, each once.
 */
export function bundle(modules, entry) {
  const parsed = new Map(Object.entries(modules).map(([name, source]) => [name, parseModule(name, source)]));
  const order = [], state = new Map();
  const visit = (name, from) => {
    if (!parsed.has(name)) fail(from ?? name, `imports "${name}", which is not one of the joined modules`);
    if (state.get(name) === 'done') return;
    if (state.get(name) === 'visiting') fail(name, 'is part of an import cycle');
    state.set(name, 'visiting');
    for (const { from: dep } of parsed.get(name).imports) visit(dep, name);
    state.set(name, 'done');
    order.push(name);
  };
  visit(entry);
  const parts = order.map(name => {
    const { imports, exports, body } = parsed.get(name);
    for (const { from, bindings } of imports) for (const b of bindings) {
      if (!parsed.get(from).exports.includes(b.name)) fail(name, `imports ${b.name}, which ${from} does not export`);
    }
    const bind = imports.map(({ from, bindings }) =>
      `const { ${bindings.map(b => b.local === b.name ? b.name : `${b.name}: ${b.local}`).join(', ')} } = modules[${JSON.stringify(from)}];`).join('\n');
    const out = name === entry ? '' : `\nreturn { ${exports.join(', ')} };`;
    return `// ${name}\nmodules[${JSON.stringify(name)}] = (function () {\n${bind}${bind ? '\n' : ''}${body.trim()}${out}\n})();`;
  });
  return `(function () {\n'use strict';\nconst modules = {};\n${parts.join('\n\n')}\n})();\n`;
}

/** A short content hash for a file name, so a changed file gets a new address and an unchanged one stays cached. */
export const contentHash = text => crypto.createHash('sha256').update(text).digest('hex').slice(0, 10);
