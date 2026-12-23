import { useLiveQuery } from 'dexie-react-hooks';
import { TriangleAlert } from 'lucide-react';
import { db } from '../../db/index.ts';
import type { Id } from '../../domain/types.ts';
import { foreignCurrency } from '../../parser/index.ts';

/** Warns when a scanned bill isn't in rupees, because every price and UPI request is. */
export function CurrencyNotice({ photoId }: { photoId: Id | null }) {
  const currency = useLiveQuery(async () => {
    const photo = photoId === null ? undefined : await db.photos.get(photoId);
    return photo?.ocr ? foreignCurrency(photo.ocr.lines) : null;
  }, [photoId]);
  if (!currency) return null;
  return (
    <p className="mb-4 flex gap-2 rounded-card bg-surface px-4 py-3 text-subhead text-label-2">
      <TriangleAlert aria-hidden size={18} className="mt-0.5 shrink-0 text-warning" />
      <span>
        <span className="font-semibold text-label">This bill is in {currency}, not rupees.</span>{' '}
        UPI requests are in rupees and NoDues doesn’t convert, so change the prices to rupees before
        asking anyone to pay.
      </span>
    </p>
  );
}
