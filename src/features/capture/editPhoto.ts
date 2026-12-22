import { fitWithin } from '../../ocr/imagePrep.ts';
import { openPhoto } from '../../ocr/index.ts';
import { WHOLE_PHOTO, type CropBox } from './cropBox.ts';

interface PhotoEdit {
  /** Quarter turns clockwise. */
  turns?: number;
  /** The part to keep, after turning. */
  crop?: CropBox;
  /** The longest side of the result, in pixels. */
  maxSide: number;
}

/**
 * Turns, crops and shrinks a photo into a new JPEG. A new file also leaves behind what the
 * camera wrote in the old one, such as where it was taken.
 */
export async function editPhoto(
  photo: Blob,
  { turns = 0, crop = WHOLE_PHOTO, maxSide }: PhotoEdit,
): Promise<Blob> {
  const source = await openPhoto(photo);
  const sideways = turns % 2 !== 0;
  const fullWidth = sideways ? source.height : source.width;
  const fullHeight = sideways ? source.width : source.height;
  const { width, height } = fitWithin(crop.w * fullWidth, crop.h * fullHeight, maxSide);

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas.');
  context.imageSmoothingQuality = 'high';
  context.scale(width / (crop.w * fullWidth), height / (crop.h * fullHeight));
  context.translate(fullWidth * (0.5 - crop.x), fullHeight * (0.5 - crop.y));
  context.rotate((turns * Math.PI) / 2);
  context.drawImage(source, -source.width / 2, -source.height / 2);
  if ('close' in source) source.close();

  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (blob) resolve(blob);
        else reject(new Error('The photo could not be saved.'));
      },
      'image/jpeg',
      0.88,
    );
  });
}
