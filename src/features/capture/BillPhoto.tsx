import type { BBox } from '../../domain/types.ts';
import type { OcrResult } from '../../ocr/types.ts';

/** A line's box on the photo. Doubtful lines are boxed in orange. */
export interface PhotoBox {
  id: string;
  bbox: BBox;
  doubtful: boolean;
}

export type PhotoFrame = Pick<OcrResult, 'angle' | 'width' | 'height'>;

interface BillPhotoProps {
  src: string;
  frame: PhotoFrame;
  boxes: readonly PhotoBox[];
  /** The box to highlight; the others fade back. */
  selected?: string | null;
}

/**
 * The bill photo, straightened the way the reader saw it, with a box round each line.
 * It fills its parent's width at the photo's own shape.
 */
export function BillPhoto({ src, frame, boxes, selected = null }: BillPhotoProps) {
  return (
    <div
      className="relative w-full overflow-hidden bg-black"
      style={{ aspectRatio: `${String(frame.width)} / ${String(frame.height)}` }}
    >
      <img
        src={src}
        alt="The bill photo"
        draggable={false}
        className="absolute inset-0 size-full object-fill select-none"
        style={frame.angle === 0 ? undefined : { transform: `rotate(${String(frame.angle)}deg)` }}
      />
      <div aria-hidden className="absolute inset-0">
        {boxes.map(({ id, bbox, doubtful }) => {
          const isSelected = id === selected;
          return (
            <div
              key={id}
              className={`absolute rounded-[3px] transition-[opacity,background-color] duration-200 ${
                doubtful ? 'border-warning' : 'border-accent'
              } ${
                isSelected
                  ? `border-2 ${doubtful ? 'bg-warning/25' : 'bg-accent/25'}`
                  : `border-[1.5px] ${selected === null ? 'opacity-80' : 'opacity-30'}`
              }`}
              style={{
                left: `${String(bbox.x * 100)}%`,
                top: `${String(bbox.y * 100)}%`,
                width: `${String(bbox.w * 100)}%`,
                height: `${String(bbox.h * 100)}%`,
              }}
            />
          );
        })}
      </div>
    </div>
  );
}
