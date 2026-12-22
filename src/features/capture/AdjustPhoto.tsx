import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { RotateCw, ScanText } from 'lucide-react';
import { usePhotoUrl } from '../../lib/usePhotoUrl.ts';
import { Screen } from '../../ui/Screen.tsx';
import { buttonClass } from '../../ui/button.ts';
import { CORNERS, moveCorner, turnCrop, WHOLE_PHOTO, type Corner } from './cropBox.ts';
import { editPhoto } from './editPhoto.ts';

/** How far an arrow key moves a corner. */
const KEY_STEP = 0.02;

const keyMoves: Partial<Record<string, [number, number]>> = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, -KEY_STEP],
  ArrowDown: [0, KEY_STEP],
};

interface AdjustPhotoProps {
  photo: Blob;
  onDone: (photo: Blob) => void;
  onError: () => void;
}

/** Turns a sideways bill upright and cuts away the table around it before reading. */
export function AdjustPhoto({ photo, onDone, onError }: AdjustPhotoProps) {
  const [turns, setTurns] = useState(0);
  const [crop, setCrop] = useState(WHOLE_PHOTO);
  const [preview, setPreview] = useState<{ bytes: ArrayBuffer; type: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  const previewUrl = usePhotoUrl(preview);
  const failed = useRef(onError);

  useEffect(() => {
    let live = true;
    editPhoto(photo, { turns, maxSide: 1200 })
      .then(async (blob) => {
        const bytes = await blob.arrayBuffer();
        if (live) setPreview({ bytes, type: blob.type });
      })
      .catch(() => {
        if (live) failed.current();
      });
    return () => {
      live = false;
    };
  }, [photo, turns]);

  const drag = (corner: Corner) => (event: PointerEvent<HTMLButtonElement>) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const dx = event.movementX / box.width;
    const dy = event.movementY / box.height;
    setCrop((c) => moveCorner(c, corner, dx, dy));
  };
  const nudge = (corner: Corner) => (event: KeyboardEvent) => {
    const move = keyMoves[event.key];
    if (!move) return;
    event.preventDefault();
    setCrop((c) => moveCorner(c, corner, ...move));
  };

  async function done() {
    setSaving(true);
    try {
      onDone(await editPhoto(photo, { turns, crop, maxSide: 2400 }));
    } catch {
      onError();
    }
  }

  const percent = (n: number) => `${String(n * 100)}%`;

  return (
    <Screen
      title="Rotate or crop"
      back={{ to: '/', label: 'Bills' }}
      footer={
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            className={buttonClass('secondary')}
            onClick={() => {
              setTurns((t) => (t + 1) % 4);
              setCrop(turnCrop);
            }}
          >
            <RotateCw aria-hidden size={20} />
            Rotate
          </button>
          <button
            type="button"
            className={buttonClass('primary')}
            disabled={saving || !preview}
            onClick={() => void done()}
          >
            <ScanText aria-hidden size={20} />
            Read bill
          </button>
        </div>
      }
    >
      <p className="mb-5 text-subhead text-label-2">
        Turn the bill upright, then drag the corners to fit it.
      </p>
      {previewUrl && (
        <div className="flex justify-center px-3">
          <div ref={frame} className="relative">
            <img
              src={previewUrl}
              alt="The bill to read"
              draggable={false}
              className="block max-h-[52dvh] max-w-full select-none"
            />
            <div aria-hidden className="absolute inset-0 overflow-hidden">
              <div
                className="absolute border-2 border-white shadow-[0_0_0_100vmax_rgb(0_0_0/0.55)]"
                style={{
                  left: percent(crop.x),
                  top: percent(crop.y),
                  width: percent(crop.w),
                  height: percent(crop.h),
                }}
              />
            </div>
            {CORNERS.map((corner) => (
              <button
                key={corner}
                type="button"
                aria-label={`Move the ${corner} corner`}
                onPointerDown={(e) => {
                  e.currentTarget.setPointerCapture(e.pointerId);
                }}
                onPointerMove={drag(corner)}
                onKeyDown={nudge(corner)}
                className="absolute grid size-11 -translate-1/2 touch-none place-items-center rounded-full"
                style={{
                  left: percent(crop.x + (corner.endsWith('right') ? crop.w : 0)),
                  top: percent(crop.y + (corner.startsWith('bottom') ? crop.h : 0)),
                }}
              >
                <span aria-hidden className="size-5 rounded-full border-2 border-white bg-accent" />
              </button>
            ))}
          </div>
        </div>
      )}
    </Screen>
  );
}
