/** One object URL per stored photo, reused across renders so it's decoded once. */
const urls = new WeakMap<ArrayBuffer, string>();

/**
 * An object URL for a stored photo's bytes. Photos opened per visit are few, so URLs are kept for
 * the page's lifetime rather than revoked, which StrictMode's double effects would otherwise break.
 */
export function usePhotoUrl(photo: { bytes: ArrayBuffer; type: string } | null | undefined) {
  if (!photo?.bytes) return null;
  let url = urls.get(photo.bytes);
  if (!url) {
    url = URL.createObjectURL(new Blob([photo.bytes], { type: photo.type }));
    urls.set(photo.bytes, url);
  }
  return url;
}
