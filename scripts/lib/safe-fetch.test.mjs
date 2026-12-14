import test from 'node:test';
import assert from 'node:assert/strict';
import { publicUrlProblem, fetchFollowing, readCapped, svgProblem, MAX_HOPS } from './safe-fetch.mjs';

// A stand-in for fetch that answers from a table of address → response.
const site = routes => {
  const asked = [];
  const fetchImpl = async (url, init) => {
    asked.push(url);
    assert.equal(init.redirect, 'manual', 'redirects are never followed by fetch itself');
    const route = routes[url];
    if (!route) return new Response('missing', { status: 404 });
    return route.redirect ? new Response(null, { status: route.status ?? 302, headers: { location: route.redirect } }) : new Response(route.body ?? 'ok', { status: 200 });
  };
  return { fetchImpl, asked };
};

test('only public http(s) addresses may be fetched', () => {
  for (const ok of ['https://example.com/', 'http://news.example.org/a?b=c', 'https://[2606:4700::1111]/']) assert.equal(publicUrlProblem(ok), null, ok);
  for (const bad of ['file:///etc/passwd', 'ftp://example.com/', 'http://localhost:8080/', 'http://127.0.0.1/', 'http://2130706433/',
    'http://10.0.0.5/', 'http://172.20.1.1/', 'http://192.168.1.1/', 'http://169.254.169.254/latest/meta-data/', 'http://100.64.0.1/',
    'http://[::1]/', 'http://[fd00::1]/', 'http://printer.local/', 'http://metadata.google.internal/', 'http://intranet/', 'https://user:pw@example.com/']) {
    assert.ok(publicUrlProblem(bad), bad);
  }
  assert.equal(publicUrlProblem('http://172.32.0.1/'), null, '172.32 is outside 172.16/12');
});

test('a redirect to another site is checked as that site before it is requested', async () => {
  const { fetchImpl, asked } = site({
    'https://a.test/page': { redirect: 'https://b.test/moved' },
    'https://b.test/moved': { body: 'hello' },
  });
  const checked = [];
  const ok = await fetchFollowing('https://a.test/page', { fetchImpl, checkHop: async url => { checked.push(url.origin); return null; } });
  assert.equal(ok.url, 'https://b.test/moved');
  assert.equal(await ok.res.text(), 'hello');
  assert.deepEqual(checked, ['https://a.test', 'https://b.test'], 'each hop is checked');
  // The second site refuses (robots.txt, say): it is never requested.
  const refused = await fetchFollowing('https://a.test/page', { fetchImpl, checkHop: async url => url.origin === 'https://b.test' ? 'robots.txt disallows it' : null });
  assert.match(refused.refused, /redirected to https:\/\/b\.test\/moved: robots\.txt disallows it/);
  assert.ok(!asked.slice(2).includes('https://b.test/moved'));
});

test('a redirect to a private address or a loop is refused', async () => {
  const internal = site({ 'https://a.test/': { redirect: 'http://169.254.169.254/latest/meta-data/' } });
  assert.match((await fetchFollowing('https://a.test/', { fetchImpl: internal.fetchImpl })).refused, /private address/);
  assert.deepEqual(internal.asked, ['https://a.test/']);
  const loop = site({ 'https://a.test/1': { redirect: '/2' }, 'https://a.test/2': { redirect: '/1' } });
  assert.match((await fetchFollowing('https://a.test/1', { fetchImpl: loop.fetchImpl })).refused, new RegExp(`more than ${MAX_HOPS} redirects`));
  // A relative Location resolves against the address that sent it.
  const relative = site({ 'https://a.test/x/1': { redirect: '../y' }, 'https://a.test/y': { body: 'y' } });
  assert.equal((await fetchFollowing('https://a.test/x/1', { fetchImpl: relative.fetchImpl })).url, 'https://a.test/y');
});

test('a body is read as a stream and refused past its limit', async () => {
  assert.equal((await readCapped(new Response('small'), 100)).toString(), 'small');
  await assert.rejects(readCapped(new Response('x'.repeat(200), { headers: { 'content-length': '200' } }), 100), /larger than 100 bytes \(200\)/);
  // No length given: the stream is stopped once it passes the limit.
  let pulled = 0;
  const endless = new ReadableStream({ pull(controller) { pulled++; controller.enqueue(new Uint8Array(64)); } });
  await assert.rejects(readCapped(new Response(endless), 1000), /larger than 1000 bytes/);
  assert.ok(pulled < 40, 'reading stops soon after the limit');
});

test('an SVG with a script, handler or outside link is not stored as is', () => {
  const plain = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10"><defs><linearGradient id="g"/></defs><rect fill="url(#g)" width="10" height="10"/><use href="#g"/></svg>';
  assert.equal(svgProblem(plain), null, 'the namespace, fragment links and gradients are fine');
  const cases = {
    '<svg><script>alert(1)</script></svg>': /script/,
    '<svg onload="alert(1)"></svg>': /event handler/,
    '<svg><a href="javascript:alert(1)"><text>x</text></a></svg>': /script link/,
    '<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>': /entity/,
    '<svg><foreignObject><iframe src="https://evil.test"/></foreignObject></svg>': /embedded/,
    '<svg><image href="https://tracker.test/pixel.png"/></svg>': /link to another file/,
    '<svg><style>rect{fill:url(https://tracker.test/x)}</style></svg>': /loads another file/,
    '<svg><style>@import "https://evil.test/a.css";</style></svg>': /import/,
  };
  for (const [svg, why] of Object.entries(cases)) assert.match(svgProblem(svg) ?? '', why, svg);
  assert.equal(svgProblem('<svg><image href="data:image/png;base64,AAAA"/></svg>'), null, 'an embedded raster image is fine');
});
