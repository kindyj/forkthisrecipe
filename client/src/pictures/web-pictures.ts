import type { Picked, Pictures } from './pictures';

/**
 * The longest side of a picture that is sent. The AI's cost does not grow with a picture's size, and
 * at this one the small print of a cookbook page can still be read.
 */
export const LONGEST_SIDE_PX = 2048;
const JPEG_QUALITY = 0.8;
/** Named one by one, and without HEIC, so that Safari turns an iPhone's pictures into JPEG. */
const ACCEPTED_TYPES = 'image/jpeg,image/png,image/webp';

/** The browser's globals are reached on each call: an iPhone app has none. */
export const webPictures: Pictures = {
  // A finger is the best sign of a phone or tablet. Elsewhere `capture` only opens the files.
  hasCamera: () => window.matchMedia('(pointer: coarse)').matches,
  take: async () => pick(await askForFiles({ is_camera: true }), 1),
  choose: async (max_count) => pick(await askForFiles({ is_camera: false }), max_count),
};

/** Opens the browser's own chooser, which it allows only during a press. */
function askForFiles({ is_camera }: { is_camera: boolean }): Promise<File[]> {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = ACCEPTED_TYPES;
  input.multiple = !is_camera;
  if (is_camera) input.setAttribute('capture', 'environment');
  input.style.display = 'none';
  // Safari may forget an input that is on no page before the member has chosen.
  document.body.append(input);
  return new Promise((resolve) => {
    const finish = () => {
      input.remove();
      resolve([...(input.files ?? [])]);
    };
    input.addEventListener('change', finish, { once: true });
    input.addEventListener('cancel', finish, { once: true });
    input.click();
  });
}

async function pick(files: File[], max_count: number): Promise<Picked> {
  const picked: Picked = {
    jpegs_base64: [],
    unreadable_count: 0,
    left_out_count: Math.max(0, files.length - max_count),
  };
  // One after another: a phone may not have room for several opened pictures.
  for (const file of files.slice(0, max_count)) {
    const jpeg_base64 = await toJpeg(file);
    if (jpeg_base64 === undefined) picked.unreadable_count += 1;
    else picked.jpegs_base64.push(jpeg_base64);
  }
  return picked;
}

/**
 * Draws a picture again, upright and no larger than needed. What the file said besides, such as where
 * it was taken, is left behind. Nothing for a file the browser cannot open as a picture.
 */
async function toJpeg(file: File): Promise<string | undefined> {
  const bitmap = await createImageBitmap(file).catch(() => undefined);
  if (!bitmap) return undefined;
  const scale = Math.min(1, LONGEST_SIDE_PX / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  // A JPEG has no see-through parts. Without this they turn black, and black words with them.
  context.fillStyle = 'white';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const [start, jpeg_base64] = canvas.toDataURL('image/jpeg', JPEG_QUALITY).split(',');
  return start === 'data:image/jpeg;base64' ? jpeg_base64 : undefined;
}
