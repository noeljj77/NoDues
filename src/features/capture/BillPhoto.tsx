import type { ReactNode } from 'react';
import type { OcrResult } from '../../ocr/types.ts';

/** Below this, a line is marked for checking. */
export const LOW_CONFIDENCE = 0.8;

interface BillPhotoProps {
  src: string;
  ocr: Pick<OcrResult, 'lines' | 'angle' | 'width' | 'height'>;
  /** Index of the line to highlight. */
  selected?: number | null;
  /** Draw a box round every line read. */
  showBoxes?: boolean;
  children?: ReactNode;
}

/**
 * The bill photo, straightened the way the reader saw it, with a box round each line it read.
 * Doubtful lines are boxed in orange; the selected line is filled.
 */
export function BillPhoto({
  src,
  ocr,
  selected = null,
  showBoxes = true,
  children,
}: BillPhotoProps) {
  return (
    <div
      className="relative overflow-hidden rounded-card bg-black"
      style={{ aspectRatio: `${String(ocr.width)} / ${String(ocr.height)}` }}
    >
      <img
        src={src}
        alt="The bill photo"
        className="absolute inset-0 size-full object-fill"
        style={ocr.angle === 0 ? undefined : { transform: `rotate(${String(ocr.angle)}deg)` }}
      />
      {showBoxes && (
        <div aria-hidden className="absolute inset-0">
          {ocr.lines.map((line, i) => {
            const doubtful = line.confidence < LOW_CONFIDENCE;
            const isSelected = i === selected;
            return (
              <div
                key={i}
                className={`absolute rounded-[3px] border-2 transition-colors duration-150 ${
                  doubtful ? 'border-warning' : 'border-accent'
                } ${isSelected ? (doubtful ? 'bg-warning/30' : 'bg-accent/30') : ''} ${
                  selected !== null && !isSelected ? 'opacity-40' : ''
                }`}
                style={{
                  left: `${String(line.bbox.x * 100)}%`,
                  top: `${String(line.bbox.y * 100)}%`,
                  width: `${String(line.bbox.w * 100)}%`,
                  height: `${String(line.bbox.h * 100)}%`,
                }}
              />
            );
          })}
        </div>
      )}
      {children}
    </div>
  );
}
