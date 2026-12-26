import { MAX_PHOTO_CHARS } from '@/lib/smartFill';

const MAX_EDGE = 2000; // enough to read small print on a receipt
const TRIES = [[MAX_EDGE, 0.82], [1600, 0.75], [1200, 0.65]] as const;

/** Width and height scaled down (never up) so the longer side fits `max`. */
export function fitWithin(w: number, h: number, max: number): { w: number; h: number } {
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/**
 * A photo made small enough to send, as JPEG. Drawing it again also drops hidden data
 * such as where it was taken. Throws 'bad_photo' (not a readable image) or 'photo_size'.
 */
export async function shrinkPhoto(file: File): Promise<{ type: 'image/jpeg'; data: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/svg+xml') throw new Error('bad_photo');
  const bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('bad_photo'); });
  try {
    for (const [edge, quality] of TRIES) {
      const { w, h } = fitWithin(bitmap.width, bitmap.height, edge);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const g = canvas.getContext('2d');
      if (!g) throw new Error('bad_photo');
      g.fillStyle = '#fff'; // see-through images would turn black as JPEG
      g.fillRect(0, 0, w, h);
      g.drawImage(bitmap, 0, 0, w, h);
      const data = canvas.toDataURL('image/jpeg', quality).split(',')[1] ?? '';
      if (data && data.length <= MAX_PHOTO_CHARS) return { type: 'image/jpeg', data };
    }
  } finally {
    bitmap.close();
  }
  throw new Error('photo_size');
}
