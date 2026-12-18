import { useEffect, useRef, useState, type PointerEvent } from 'react';
import { Minus, Plus } from 'lucide-react';
import { useElementSize } from '../../lib/useElementSize.ts';
import { BillPhoto, type PhotoBox, type PhotoFrame } from '../capture/BillPhoto.tsx';
import { clampView, MAX_SCALE, zoomAbout, type View } from './photoView.ts';

interface PhotoViewerProps {
  open: boolean;
  onClose: () => void;
  src: string;
  frame: PhotoFrame;
  boxes: readonly PhotoBox[];
  selected: string | null;
}

interface Point {
  x: number;
  y: number;
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const middle = (a: Point, b: Point) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * The bill photo full screen, black behind it. Pinch or double-tap to zoom, drag to move
 * around; the + and − buttons do the same for anyone who can't pinch.
 */
export function PhotoViewer({ open, onClose, src, frame, boxes, selected }: PhotoViewerProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const area = useRef<HTMLDivElement>(null);
  const port = useElementSize(area);
  const fitWidth = Math.min(port.width, (port.height * frame.width) / frame.height);
  const canvas = { width: fitWidth, height: (fitWidth * frame.height) / frame.width };
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const shown = clampView(view, port, canvas);

  const pointers = useRef(new Map<number, Point>());
  const pinch = useRef<{ distance: number; middle: Point; view: View } | null>(null);
  const lastTap = useRef<{ at: number; point: Point } | null>(null);
  const moved = useRef(false);

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      setView({ scale: 1, x: 0, y: 0 });
      element.showModal();
    }
    if (!open && element.open) element.close();
  }, [open]);

  const pointOf = (e: PointerEvent): Point => {
    const rect = area.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  };

  const zoomBy = (factor: number, point: Point = { x: port.width / 2, y: port.height / 2 }) => {
    setView((v) => clampView(zoomAbout(clampView(v, port, canvas), factor, point), port, canvas));
  };

  function down(e: PointerEvent) {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, pointOf(e));
    moved.current = false;
    const [a, b] = [...pointers.current.values()];
    if (a && b) pinch.current = { distance: distance(a, b), middle: middle(a, b), view: shown };
  }

  function move(e: PointerEvent) {
    const before = pointers.current.get(e.pointerId);
    if (!before) return;
    const point = pointOf(e);
    pointers.current.set(e.pointerId, point);
    if (distance(before, point) > 2) moved.current = true;
    const [a, b] = [...pointers.current.values()];
    const start = pinch.current;
    if (a && b && start) {
      const now = middle(a, b);
      const zoomed = zoomAbout(start.view, distance(a, b) / start.distance, start.middle);
      setView(
        clampView(
          { ...zoomed, x: zoomed.x + now.x - start.middle.x, y: zoomed.y + now.y - start.middle.y },
          port,
          canvas,
        ),
      );
    } else if (a) {
      setView((v) =>
        clampView({ ...v, x: v.x + point.x - before.x, y: v.y + point.y - before.y }, port, canvas),
      );
    }
  }

  function up(e: PointerEvent) {
    const point = pointers.current.get(e.pointerId);
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
    if (!point || moved.current || pointers.current.size > 0) return;
    const tap = lastTap.current;
    if (tap && e.timeStamp - tap.at < 320 && distance(tap.point, point) < 30) {
      lastTap.current = null;
      if (shown.scale > 1.05) setView({ scale: 1, x: 0, y: 0 });
      else zoomBy(2.5, point);
    } else {
      lastTap.current = { at: e.timeStamp, point };
    }
  }

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-label="Bill photo"
      className="fixed inset-0 m-0 h-dvh max-h-none w-full max-w-none bg-black p-0 text-white backdrop:bg-black"
    >
      <div className="flex h-full flex-col">
        <header className="pt-safe px-safe flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                zoomBy(1 / 1.6);
              }}
              disabled={shown.scale <= 1}
              aria-label="Zoom out"
              className="grid size-11 place-items-center rounded-full text-white transition-opacity active:opacity-50 disabled:opacity-30"
            >
              <Minus aria-hidden size={22} />
            </button>
            <button
              type="button"
              onClick={() => {
                zoomBy(1.6);
              }}
              disabled={shown.scale >= MAX_SCALE}
              aria-label="Zoom in"
              className="grid size-11 place-items-center rounded-full text-white transition-opacity active:opacity-50 disabled:opacity-30"
            >
              <Plus aria-hidden size={22} />
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-2 text-body font-semibold text-white active:opacity-60"
          >
            Done
          </button>
        </header>
        <div
          ref={area}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          onWheel={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            zoomBy(Math.exp(-e.deltaY * 0.002), {
              x: e.clientX - rect.left,
              y: e.clientY - rect.top,
            });
          }}
          className="relative flex-1 touch-none overflow-hidden"
        >
          {canvas.width > 0 && (
            <div
              className="absolute top-0 left-0 origin-top-left"
              style={{
                width: canvas.width,
                transform: `translate(${String(shown.x)}px, ${String(shown.y)}px) scale(${String(shown.scale)})`,
              }}
            >
              <BillPhoto src={src} frame={frame} boxes={boxes} selected={selected} />
            </div>
          )}
        </div>
        <p className="pb-safe px-safe py-3 text-center text-footnote text-white/70">
          Pinch or double-tap to zoom
        </p>
      </div>
    </dialog>
  );
}
