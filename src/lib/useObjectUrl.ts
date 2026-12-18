/** One object URL per blob, reused across renders so the same photo is decoded once. */
const urls = new WeakMap<Blob, string>();

/**
 * An object URL for `blob`. Photos are few and small in number per visit, so URLs are kept for the
 * page's lifetime rather than revoked, which StrictMode's double effects would otherwise break.
 */
export function useObjectUrl(blob: Blob | null | undefined): string | null {
  if (!blob) return null;
  let url = urls.get(blob);
  if (!url) {
    url = URL.createObjectURL(blob);
    urls.set(blob, url);
  }
  return url;
}
