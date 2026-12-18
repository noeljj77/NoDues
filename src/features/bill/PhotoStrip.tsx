import { useEffect, useRef, useState } from 'react';
import { Expand } from 'lucide-react';
import { useElementSize } from '../../lib/useElementSize.ts';
import { BillPhoto, type PhotoBox, type PhotoFrame } from '../capture/BillPhoto.tsx';
import { fitRegion, regionFor } from './photoView.ts';

interface PhotoStripProps {
  src: string;
  frame: PhotoFrame;
  boxes: readonly PhotoBox[];
  /** The line being looked at: the strip moves to show it. */
  selected: string | null;
  onOpen: () => void;
}

/**
 * A window onto the bill photo that stays at the top of the screen while the lines scroll
 * under it, and glides to the line being edited. Tapping it opens the photo full screen.
 */
export function PhotoStrip({ src, frame, boxes, selected, onOpen }: PhotoStripProps) {
  const ref = useRef<HTMLButtonElement>(null);
  const port = useElementSize(ref);
  // Glide between lines, but not into the first view as the photo appears.
  const [glide, setGlide] = useState(false);
  useEffect(() => {
    if (port.width === 0 || glide) return;
    const frame = requestAnimationFrame(() => {
      setGlide(true);
    });
    return () => {
      cancelAnimationFrame(frame);
    };
  }, [port.width, glide]);
  const canvas = { width: port.width, height: (port.width * frame.height) / frame.width };
  const selectedBox = boxes.find((box) => box.id === selected)?.bbox ?? null;
  const region = regionFor(
    boxes.map((box) => box.bbox),
    selectedBox,
  );
  const view =
    region && port.width > 0
      ? fitRegion(region, port, canvas, selectedBox ? 'centre' : 'top')
      : { scale: 1, x: 0, y: 0 };

  return (
    <div className="sticky top-[calc(env(safe-area-inset-top)+2.75rem)] z-10 mb-2 bg-bg pb-2">
      <button
        ref={ref}
        type="button"
        onClick={onOpen}
        aria-label="Open the bill photo full screen"
        className="relative block h-[clamp(9rem,24dvh,13rem)] w-full overflow-hidden rounded-card bg-black shadow-[0_4px_16px_rgb(0_0_0/0.18)]"
      >
        <div
          className={`origin-top-left ${glide ? 'transition-transform duration-300 ease-ios' : ''}`}
          style={{
            width: port.width,
            transform: `translate(${String(view.x)}px, ${String(view.y)}px) scale(${String(view.scale)})`,
          }}
        >
          <BillPhoto src={src} frame={frame} boxes={boxes} selected={selected} />
        </div>
        <span
          aria-hidden
          className="absolute right-2 bottom-2 grid size-8 place-items-center rounded-full bg-black/60 text-white"
        >
          <Expand size={16} strokeWidth={2.25} />
        </span>
      </button>
    </div>
  );
}
