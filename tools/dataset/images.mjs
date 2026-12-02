// Card images: each selected work's picture, fetched small (the Met's "web-large", the AIC's and
// the Rijksmuseum's IIIF at 400 px, Commons' 400 px thumbnail), kept in the HTTP cache, and turned
// into a ~320 px WebP with sharp. A work whose image cannot be fetched, is not an image, or is
// smaller than 150 px on its long side is reported back, and the selection picks again without it.
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { pool } from './lib/http.mjs';
import { AIC_HEADERS } from './sources/aic.mjs';
import { resolveImage as resolveMet } from './sources/met.mjs';

export const IMAGE = { long: 320, quality: 85, effort: 6, minSource: 150, maxBytes: 32000, minBytes: 1200 };

sharp.cache(false);
sharp.concurrency(1);

async function exists(file) {
  try {
    return (await stat(file)).size >= IMAGE.minBytes;
  } catch {
    return false;
  }
}

/** Shrinks an image buffer to a WebP; null if it is unreadable or too small. */
export async function toWebp(buf) {
  let meta;
  try {
    meta = await sharp(buf).metadata();
  } catch {
    return null;
  }
  if (!meta.width || !meta.height || Math.max(meta.width, meta.height) < IMAGE.minSource) return null;
  const make = (q) =>
    sharp(buf).rotate().resize(IMAGE.long, IMAGE.long, { fit: 'inside', withoutEnlargement: true })
      .flatten({ background: '#ffffff' }).webp({ quality: q, effort: IMAGE.effort }).toBuffer();
  let out = await make(IMAGE.quality);
  // A busy image can come out large; step the quality down a little rather than blow the budget.
  for (let q = IMAGE.quality - 10; out.length > IMAGE.maxBytes && q >= 45; q -= 10) out = await make(q);
  // A WebP this small is a blank or near-blank picture (a placeholder, a black frame).
  return out.length < IMAGE.minBytes ? null : out;
}

/**
 * Makes img/<id>.webp for every work (skipping those already made). Returns { failed, transient }:
 * `failed` works have no usable image (a definite answer, remembered so they are not picked again);
 * `transient` ones hit network trouble (blocked, timed out) and only need the stage to be rerun.
 */
export async function makeImages(works, { http, outDir, log }) {
  const dir = join(outDir, 'img');
  await mkdir(dir, { recursive: true });
  const failed = [], transient = [];
  let made = 0, done = 0;
  await pool(works, 4, async (w) => {
    const file = join(dir, `${w.id}.webp`);
    try {
      if (w.source === 'met' && !w.image_url) w.image_url = await resolveMet(w, http);
      if (!w.image_url) throw new Error('no image');
      if (await exists(file)) return;
      const headers = w.source === 'aic' ? AIC_HEADERS : {};
      const buf = await http.get(w.image_url, 'bin', { headers });
      const webp = buf && (await toWebp(buf));
      if (!webp) throw new Error('unusable image');
      await writeFile(file, webp);
      made++;
    } catch (e) {
      (/after \d+ tries|HTTP 4\d\d \(bad/.test(e.message) ? transient : failed).push(w.id);
      log(`  image ${w.id}: ${e.message.slice(0, 160)}`);
    } finally {
      if (++done % 250 === 0) log(`  images: ${done}/${works.length}`);
    }
  });
  log(`  images: ${made} new, ${failed.length} failed, ${transient.length} to retry`);
  return { failed: failed.sort(), transient: transient.sort() };
}
