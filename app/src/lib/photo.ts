// Photos are kept 4:5 (portrait, like the cards that show them). iOS's own crop is always
// square, so we crop in code: the largest centered 4:5 rectangle in the picture.

/** The largest centered rectangle of `ratio` (width / height) inside a w × h image. */
export function centerCrop(w: number, h: number, ratio = 4 / 5): { originX: number; originY: number; width: number; height: number } {
  let width = w;
  let height = Math.round(w / ratio);
  if (height > h) {
    height = h;
    width = Math.round(h * ratio);
  }
  return { originX: Math.round((w - width) / 2), originY: Math.round((h - height) / 2), width, height };
}

/**
 * Photos are stored by their path inside the app's documents folder ("photos/x.jpg"), never
 * the absolute file URL: iOS moves the app's folder whenever a new build is installed.
 */
export const PHOTO_DIR = 'photos';
export const isStoredPhoto = (s: string) => s.startsWith(`${PHOTO_DIR}/`);
