/**
 * Downloads the reading models once and keeps them in the phone's Cache Storage, so every scan
 * after the first works offline. Works in a worker or on the page.
 */

/** Bump when the models change, so phones fetch the new ones and drop the old. */
export const MODEL_CACHE = 'nodues-ocr-v1';

async function openCache(): Promise<Cache | null> {
  // Cache Storage needs a secure context (https or localhost).
  if (typeof caches === 'undefined') return null;
  try {
    const cache = await caches.open(MODEL_CACHE);
    // Drop caches left by older model versions.
    for (const name of await caches.keys()) {
      if (name.startsWith('nodues-ocr-') && name !== MODEL_CACHE) await caches.delete(name);
    }
    return cache;
  } catch {
    return null;
  }
}

async function readAll(response: Response, onBytes: (n: number) => void): Promise<Uint8Array> {
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    onBytes(buffer.byteLength);
    return buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
    onBytes(value.byteLength);
  }
  const out = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Loads each URL's bytes, from the cache when it's there. `onProgress` reports bytes downloaded
 * out of bytes to download; it isn't called when everything was cached.
 */
export async function loadModels(
  urls: string[],
  onProgress?: (loaded: number, total: number) => void,
): Promise<Uint8Array[]> {
  const cache = await openCache();
  const cached = cache
    ? await Promise.all(urls.map((url) => cache.match(url)))
    : urls.map(() => undefined);
  const missing = urls.filter((_, i) => !cached[i]);
  const responses = await Promise.all(
    missing.map(async (url) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Couldn't download ${url} (${String(response.status)}).`);
      return response;
    }),
  );
  const total = responses.reduce((s, r) => s + Number(r.headers.get('content-length') ?? 0), 0);
  let loaded = 0;
  if (missing.length > 0) onProgress?.(0, total);

  const downloaded = new Map<string, Uint8Array>();
  await Promise.all(
    responses.map(async (response, i) => {
      const url = missing[i] ?? '';
      const bytes = await readAll(response, (n) => {
        loaded += n;
        onProgress?.(loaded, Math.max(total, loaded));
      });
      downloaded.set(url, bytes);
      // Only whole files go in the cache, so a dropped connection can't leave half a model.
      await cache
        ?.put(
          url,
          new Response(bytes.slice().buffer, {
            headers: { 'content-type': response.headers.get('content-type') ?? '' },
          }),
        )
        .catch(() => undefined);
    }),
  );

  // Drop files from older app versions, such as a runtime whose hashed name has changed.
  if (cache) {
    const wanted = new Set(urls);
    for (const request of await cache.keys()) {
      if (!wanted.has(request.url)) await cache.delete(request).catch(() => false);
    }
  }

  return Promise.all(
    urls.map(async (url, i) => {
      const hit = cached[i];
      if (hit) return new Uint8Array(await hit.arrayBuffer());
      return downloaded.get(url) ?? new Uint8Array();
    }),
  );
}

/** True when every URL is already cached, so reading can start without a download. */
export async function modelsCached(urls: string[]): Promise<boolean> {
  const cache = await openCache();
  if (!cache) return false;
  const hits = await Promise.all(urls.map((url) => cache.match(url)));
  return hits.every(Boolean);
}
