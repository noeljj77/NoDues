import { useState } from 'react';
import { Link } from 'react-router';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../../db/index.ts';
import { billPhoto, billTitle, type LoadedBill } from '../../db/bills.ts';
import { useObjectUrl } from '../../lib/useObjectUrl.ts';
import { Screen } from '../../ui/Screen.tsx';
import { buttonClass } from '../../ui/button.ts';
import { BillPhoto, LOW_CONFIDENCE } from '../capture/BillPhoto.tsx';
import { WithBill } from './useBill.tsx';

function ScanResult({ loaded }: { loaded: LoadedBill }) {
  const photo = useLiveQuery(() => billPhoto(db, loaded.bill), [loaded.bill]);
  const src = useObjectUrl(photo?.blob);
  const [selected, setSelected] = useState<number | null>(null);
  const ocr = photo?.ocr;
  const doubtful = ocr?.lines.filter((l) => l.confidence < LOW_CONFIDENCE).length ?? 0;

  return (
    <Screen
      title="What NoDues read"
      back={{ to: '/', label: 'Bills' }}
      footer={
        <Link to={`/bills/${loaded.bill.id}/lines`} className={buttonClass('primary', 'w-full')}>
          Type the items
        </Link>
      }
    >
      {ocr && src ? (
        <>
          <p className="mb-3 text-subhead text-label-2">
            {billTitle(loaded.bill)} · {ocr.lines.length} lines in {(ocr.ms / 1000).toFixed(1)} s
            {doubtful > 0 && ` · ${String(doubtful)} to check`}
            {ocr.engine === 'tesseract' && '. Read with the backup reader, so check each line.'}
          </p>
          <BillPhoto src={src} ocr={ocr} selected={selected} />
          <ul className="mt-4 divide-y divide-separator overflow-hidden rounded-card bg-surface">
            {ocr.lines.map((line, i) => (
              <li key={i}>
                <button
                  type="button"
                  aria-pressed={selected === i}
                  onClick={() => {
                    setSelected(selected === i ? null : i);
                  }}
                  className="flex min-h-11 w-full items-center gap-3 px-4 py-2.5 text-left text-body money active:bg-fill aria-pressed:bg-fill"
                >
                  <span className="flex-1">{line.text}</span>
                  {line.confidence < LOW_CONFIDENCE && (
                    <span className="text-footnote font-semibold text-warning">Check</span>
                  )}
                </button>
              </li>
            ))}
          </ul>
        </>
      ) : null}
    </Screen>
  );
}

export function ScanResultScreen() {
  return <WithBill>{(loaded) => <ScanResult loaded={loaded} />}</WithBill>;
}
