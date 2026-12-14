/**
 * Fetching pages and files from sites we do not control (scripts/watch.mjs,
 * scripts/fetch-logos.mjs), as small functions the tests can call with a
 * stand-in for fetch.
 *
 *  - Redirects are followed by hand, at most MAX_HOPS of them, and every hop
 *    is checked before it is requested: it must be a public http(s) address,
 *    and the caller can add its own check (robots.txt and the blocked list,
 *    for the watch). A redirect to another site is checked as that site.
 *  - Bodies are read as a stream and refused once they pass a size limit,
 *    so a huge or endless response is never held whole.
 *  - An SVG icon is a document that can carry scripts, event handlers and
 *    links to other sites. One that does is refused rather than stored.
 */

export const MAX_HOPS = 5;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

// IPv4 ranges that are not the public internet: this machine, private
// networks, link-local (cloud metadata lives there), carrier-grade NAT.
const PRIVATE_V4 = [[0, 8], [10, 8], [100.64, 10], [127, 8], [169.254, 16], [172.16, 12], [192.168, 16]];
function privateV4(host) {
  const parts = host.split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const value = ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
  return PRIVATE_V4.some(([start, bits]) => {
    const [a, b = 0] = String(start).split('.').map(Number);
    const base = ((a << 24) >>> 0) + (b << 16);
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return ((value & mask) >>> 0) === ((base & mask) >>> 0);
  });
}

/**
 * Why a URL may not be fetched, or null when it may. Names that resolve to a
 * private address are not caught here (that needs the DNS answer); the
 * scripts run on the owner's machine and read the sources they list.
 */
export function publicUrlProblem(href) {
  let url;
  try { url = new URL(href); } catch { return `not a URL (${href})`; }
  if (!['http:', 'https:'].includes(url.protocol)) return `not an http(s) address (${url.protocol})`;
  if (url.username || url.password) return 'an address with a user name or password';
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host.includes('.') && !host.includes(':')) return `not a public host (${host})`;
  if (host === 'localhost' || /\.(localhost|local|internal|home\.arpa)$/.test(host)) return `not a public host (${host})`;
  if (privateV4(host)) return `a private address (${host})`;
  if (host.includes(':') && (host === '::1' || host === '::' || /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || /^::ffff:/.test(host))) return `a private address (${host})`;
  return null;
}

/**
 * Requests `href`, following redirects by hand.
 * @param checkHop  async (url: URL) => reason or null, run before each request
 * @returns {{ res?, url, hops: string[], refused? }}  `url` is the address that answered
 */
export async function fetchFollowing(href, { fetchImpl = fetch, init = {}, maxHops = MAX_HOPS, checkHop = async () => null } = {}) {
  let current = href;
  const hops = [];
  for (let hop = 0; hop <= maxHops; hop++) {
    const problem = publicUrlProblem(current) ?? await checkHop(new URL(current));
    if (problem) return { refused: hops.length ? `redirected to ${current}: ${problem}` : problem, url: current, hops };
    const res = await fetchImpl(current, { ...init, redirect: 'manual' });
    if (!REDIRECTS.has(res.status)) return { res, url: current, hops };
    const location = res.headers.get('location');
    await res.body?.cancel?.().catch(() => {});
    if (!location) return { refused: `HTTP ${res.status} with no address to go to`, url: current, hops };
    hops.push(current);
    current = new URL(location, current).href;
  }
  return { refused: `more than ${maxHops} redirects`, url: current, hops };
}

// The body as bytes, refused once it passes `limit`.
export async function readCapped(res, limit) {
  const declared = Number(res.headers?.get?.('content-length'));
  if (Number.isFinite(declared) && declared > limit) {
    await res.body?.cancel?.().catch(() => {});
    throw new Error(`larger than ${limit} bytes (${declared})`);
  }
  if (!res.body) return Buffer.alloc(0);
  const chunks = [];
  let size = 0;
  for await (const chunk of res.body) {
    size += chunk.length;
    // Leaving the loop cancels the stream: the rest is never downloaded.
    if (size > limit) throw new Error(`larger than ${limit} bytes`);
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks);
}

/**
 * Why an SVG is not safe to store and serve as an icon, or null. Anything
 * that runs, embeds another document, reaches outside the file or declares
 * entities is refused; the fetcher then tries the next icon the site offers.
 */
export function svgProblem(text) {
  const svg = String(text);
  const rules = [
    [/<script\b/i, 'a script'],
    [/\son[a-z]+\s*=/i, 'an event handler'],
    [/javascript:|vbscript:/i, 'a script link'],
    [/<!DOCTYPE|<!ENTITY/i, 'a document type or entity declaration'],
    [/<(foreignObject|iframe|embed|object|audio|video|animate|set)\b/i, 'embedded or animated content'],
    [/\b(?:xlink:)?href\s*=\s*["']\s*(?!#|data:image\/(?:png|jpeg|gif|webp);)/i, 'a link to another file'],
    [/url\(\s*["']?\s*(?!#|data:image\/(?:png|jpeg|gif|webp);)/i, 'a style that loads another file'],
    [/@import/i, 'a style import'],
  ];
  for (const [pattern, what] of rules) if (pattern.test(svg)) return `the SVG carries ${what}`;
  if (!/<svg[\s>]/i.test(svg)) return 'not an SVG';
  return null;
}
