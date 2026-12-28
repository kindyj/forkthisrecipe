import type { Picked, Pictures } from '@/pictures';

/** A device whose camera and pictures give what a test puts in `waiting`, one after another. A promise opens slowly. */
export function smallPictures(
  waiting: (Partial<Picked> | Promise<Partial<Picked>> | Error)[] = [],
  has_camera = true,
) {
  const asked: ('camera' | number)[] = [];
  async function next(): Promise<Picked> {
    const picked = (await waiting.shift()) ?? {};
    if (picked instanceof Error) throw picked;
    return { jpegs_base64: [], unreadable_count: 0, left_out_count: 0, ...picked };
  }
  const pictures: Pictures = {
    hasCamera: () => has_camera,
    take() {
      asked.push('camera');
      return next();
    },
    choose(max_count) {
      asked.push(max_count);
      return next();
    },
  };
  return { ...pictures, asked };
}
