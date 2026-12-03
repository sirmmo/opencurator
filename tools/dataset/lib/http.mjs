// The builder's only door to the network: a polite, cached HTTP client. Every response (API JSON
// and image bytes alike) is kept on disk under the cache directory, keyed by a hash of the method,
// URL and body, so a rerun reads the disk and never asks the museums twice. Each host gets a
// minimum gap between requests (the museums ask for restraint), and transient errors (403/429/5xx,
// network failures) are retried with growing back-off. A definite answer, even a 404, is cached too.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

// A generic name for the client: what it is, with no personal contact.
export const USER_AGENT = 'OpenCurator-dataset/0.2 (open-source museum game dataset builder)';

/** Minimum milliseconds between two requests to the same host. Unlisted hosts get 250 ms. A 429
 *  answer's Retry-After is obeyed too. */
const GAPS = {
  'collectionapi.metmuseum.org': 900, // its CDN blocks bursts
  'images.metmuseum.org': 250,
  'api.artic.edu': 1100, // the AIC allows 60 requests a minute
  'www.artic.edu': 1000, // the IIIF server's firewall blocks faster clients
  'query.wikidata.org': 2500,
  'www.wikidata.org': 3000, // Wikimedia's API limits anonymous clients (429 with Retry-After)
  'commons.wikimedia.org': 500,
  'upload.wikimedia.org': 150,
  'data.rijksmuseum.nl': 200,
  'id.rijksmuseum.nl': 150,
  'iiif.micr.io': 120,
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nextSlot = new Map(); // host -> earliest time the next request may start

async function waitTurn(host) {
  const gap = GAPS[host] ?? 250;
  const now = Date.now();
  const at = Math.max(now, nextSlot.get(host) ?? 0);
  nextSlot.set(host, at + gap);
  if (at > now) await sleep(at - now);
}

/** A client bound to one cache directory. `offline` forbids the network (cache misses throw). */
export function httpClient(cacheDir, { offline = false, log = () => {} } = {}) {
  let hits = 0, misses = 0;

  const pathFor = (key, host, ext) => {
    const h = createHash('sha1').update(key).digest('hex');
    return join(cacheDir, 'http', host, h.slice(0, 2), h + ext);
  };

  /**
   * Fetches a URL through the cache. kind 'json' returns parsed JSON (or null on a cached 404/410),
   * kind 'bin' returns a Buffer (or null). opts: { method, body, headers }.
   */
  async function get(url, kind = 'json', opts = {}) {
    const method = opts.method || 'GET';
    const body = opts.body ?? null;
    const host = new URL(url).host;
    const file = pathFor(`${method} ${url}\n${body ?? ''}`, host, kind === 'json' ? '.json' : '.bin');
    const miss = file + '.missing';
    try {
      const data = await readFile(file);
      hits++;
      return kind === 'json' ? JSON.parse(data.toString('utf8')) : data;
    } catch {}
    try {
      await readFile(miss);
      hits++;
      return null;
    } catch {}
    if (offline) throw new Error(`offline and not cached: ${url}`);
    misses++;
    const headers = { 'User-Agent': USER_AGENT, ...(opts.headers || {}) };
    let wait = 3000;
    for (let attempt = 1; ; attempt++) {
      await waitTurn(host);
      let res, err;
      try {
        res = await fetch(url, { method, body, headers, signal: AbortSignal.timeout(90000) });
      } catch (e) {
        err = e;
      }
      if (res && res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        if (kind === 'json') JSON.parse(buf.toString('utf8')); // never cache a broken body
        await mkdir(dirname(file), { recursive: true });
        await writeFile(file, buf);
        return kind === 'json' ? JSON.parse(buf.toString('utf8')) : buf;
      }
      if (res && (res.status === 404 || res.status === 410)) {
        await mkdir(dirname(miss), { recursive: true });
        await writeFile(miss, String(res.status));
        return null;
      }
      if (res && (res.status === 400 || res.status === 414)) throw new Error(`HTTP 400 (bad request): ${url}\n${(await res.text()).slice(0, 400)}`);
      const why = res ? `HTTP ${res.status}` : String(err?.message || err);
      if (attempt >= 7) throw new Error(`${why} after ${attempt} tries: ${url}`);
      // A Retry-After header (seconds) is obeyed, plus a little; else the back-off doubles.
      const after = Number(res?.headers?.get('retry-after'));
      const pause = Number.isFinite(after) && after > 0 ? Math.max(wait, after * 1000 + 1000) : wait;
      log(`  retry ${attempt} in ${pause} ms (${why}): ${url.slice(0, 120)}`);
      await sleep(pause);
      wait *= 2;
    }
  }

  return { get, stats: () => ({ hits, misses }) };
}

/** Runs fn over items with at most `n` in flight; results keep the input order. */
export async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0;
  const worker = async () => {
    while (i < items.length) {
      const k = i++;
      out[k] = await fn(items[k], k);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, worker));
  return out;
}
