import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderMarkdown, tocHtml, inline } from './docs-render.mjs';

test('a README link containing a quote cannot leave its href', () => {
  const html = inline('See [the page](https://a.test/"onmouseover="alert(1)).');
  assert.match(html, /<a href="https:\/\/a\.test\/&quot;onmouseover=&quot;alert\(1">the page<\/a>/);
  assert.doesNotMatch(html, /"onmouseover=/);
  assert.equal(inline("[x](https://a.test/'y')"), '<a href="https://a.test/&#39;y&#39;">x</a>');
  // A script link keeps its text and loses the link.
  assert.equal(inline('[click](javascript:alert(1))'), 'click)');
  assert.equal(inline('[ok](https://a.test/?a=1&b=2)'), '<a href="https://a.test/?a=1&amp;b=2">ok</a>');
});

test('headings in the contents list are escaped', () => {
  const { toc } = renderMarkdown('## Scores & <b>"rubrics"</b>\n\ntext');
  assert.equal(tocHtml(toc), '<li><a href="#scores-b-rubrics-b">Scores &amp; &lt;b&gt;"rubrics"&lt;/b&gt;</a></li>');
});

test('the README renders with every link target quoted safely', () => {
  const { html, toc } = renderMarkdown(fs.readFileSync(new URL('../../README.md', import.meta.url), 'utf8'));
  assert.ok(toc.length > 5);
  for (const [, href] of html.matchAll(/<a href="([^"]*)">/g)) assert.doesNotMatch(href, /["'<>]/);
});
