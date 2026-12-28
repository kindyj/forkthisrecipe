import { MAX_PICTURES } from '@forkthisrecipe/shared';
import { useState } from 'react';

import { CameraNotAllowedError, PicturesNotOpenedError, type Picked } from '@/pictures';
import { useServices } from '@/services';
import { ShownError, useSend } from '@/ui';

export interface ChosenPicture {
  id: string;
  jpeg_base64: string;
}

export type ChosenPictures = ReturnType<typeof useChosenPictures>;

/**
 * The pictures one recipe is to be read from. Kept by the screen and not by the field that shows
 * them, so that pictures still opening are known of while the member looks at another way.
 */
export function useChosenPictures({ onChange }: { onChange: () => void }) {
  const { pictures: device_pictures, device } = useServices();
  const [pictures, setPictures] = useState<ChosenPicture[]>([]);
  const { is_sending: is_opening, problem, send, forgetProblem } = useSend();
  const room_count = MAX_PICTURES - pictures.length;

  // One at a time, and none is removed meanwhile, so the room is still there when they are open.
  const add = (pick: () => Promise<Picked>) =>
    send(async () => {
      const { jpegs_base64, unreadable_count, left_out_count } = await pick().catch(explain);
      const added = jpegs_base64
        .slice(0, room_count)
        .map((jpeg_base64) => ({ id: device.makeId(), jpeg_base64 }));
      if (added.length > 0) {
        setPictures((before) => [...before, ...added]);
        onChange();
      }
      const all_left_out_count = left_out_count + jpegs_base64.length - added.length;
      const words = [
        unreadable_count > 0 && UNREADABLE,
        all_left_out_count > 0 &&
          `One recipe can have ${MAX_PICTURES} pictures. ${all_left_out_count} more ${all_left_out_count === 1 ? 'was' : 'were'} left out.`,
      ].filter((line) => line !== false);
      if (words.length > 0) throw new ShownError(words.join(' '));
    });

  return {
    pictures,
    room_count,
    is_opening,
    problem,
    forgetProblem,
    take: () => add(() => device_pictures.take()),
    choose: () => add(() => device_pictures.choose(room_count)),
    remove(id: string) {
      setPictures((before) => before.filter((picture) => picture.id !== id));
      forgetProblem();
      onChange();
    },
  };
}

const UNREADABLE = 'A file could not be opened as a picture. Use a JPEG, PNG or WebP picture.';

function explain(error: unknown): never {
  if (error instanceof PicturesNotOpenedError) {
    throw new ShownError(
      'A picture could not be opened, so none was added. Try again, one at a time if you chose several.',
    );
  }
  if (!(error instanceof CameraNotAllowedError)) throw error;
  throw new ShownError(
    'The app may not use the camera. You can allow it in the iPhone’s Settings, or choose pictures instead.',
  );
}
