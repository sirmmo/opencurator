// Small shared helpers: a stable hash for deterministic ordering, text tidying, and JSON file I/O.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';

/** A stable pseudo-random number in [0, 1) for a string: the builder's only "randomness". */
export function hash01(s) {
  return parseInt(createHash('sha1').update(String(s)).digest('hex').slice(0, 12), 16) / 2 ** 48;
}

/** Sorts a copy of the list by the stable hash of key(x): a fixed, fair shuffle. */
export const hashOrder = (list, key = String) =>
  list.map((x) => [hash01(key(x)), x]).sort((a, b) => a[0] - b[0]).map((p) => p[1]);

/** Collapses whitespace, strips tags (escaped or not) and control characters, trims, and cuts to max characters. */
export function clean(s, max = 300) {
  if (s == null) return '';
  // Some sources escape their markup ("&lt;i&gt;Tsuba&lt;/i&gt;"): unescape, then strip it.
  let t = String(s).replace(/&(lt|gt|amp|quot|#39|apos);/g, (m, e) => ({ lt: '<', gt: '>', amp: '&', quot: '"', '#39': "'", apos: "'" })[e])
    .replace(/<[^>]*>/g, ' ').replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (t.length > max) t = t.slice(0, max - 1).replace(/[\s,;:.]+\S*$/, '') + '…';
  return t;
}

export async function readJson(file, fallback) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (e) {
    if (fallback !== undefined) return fallback;
    throw e;
  }
}

export async function writeJson(file, data, pretty = false) {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(data, null, pretty ? 1 : 0) + '\n');
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
