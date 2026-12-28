import { Directory, Paths } from 'expo-file-system';
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  type ImagePickerOptions,
  type ImagePickerResult,
} from 'expo-image-picker';

import {
  CameraNotAllowedError,
  PicturesNotOpenedError,
  type Picked,
  type Pictures,
} from './pictures';

/**
 * With `base64` the picker gives a JPEG whatever the picture was, and without what the file said
 * besides, such as where it was taken. It cannot make a picture smaller in pixels, so the quality is
 * low, to keep four of them within what the server takes.
 */
const OPTIONS: ImagePickerOptions = {
  mediaTypes: 'images',
  base64: true,
  exif: false,
  quality: 0.3,
};

export const phonePictures: Pictures = {
  hasCamera: () => true,
  async take() {
    const { granted } = await requestCameraPermissionsAsync();
    if (!granted) throw new CameraNotAllowedError();
    return pick(() => launchCameraAsync(OPTIONS));
  },
  // The system's own chooser gives the app only what the member picks, so it needs no permission.
  choose: (max_count) =>
    pick(() =>
      launchImageLibraryAsync({
        ...OPTIONS,
        // A limit of 1 means one only where several are not asked for.
        allowsMultipleSelection: max_count > 1,
        selectionLimit: max_count,
        orderedSelection: true,
      }),
    ),
};

async function pick(launch: () => Promise<ImagePickerResult>): Promise<Picked> {
  try {
    const { assets } = await launch();
    const jpegs_base64 = (assets ?? []).map(({ base64 }) => {
      if (typeof base64 !== 'string') throw new Error('The picker gave a picture without Base64.');
      return base64;
    });
    return { jpegs_base64, unreadable_count: 0, left_out_count: 0 };
  } catch (error) {
    throw new PicturesNotOpenedError(undefined, { cause: error });
  } finally {
    deleteCopies();
  }
}

/**
 * The picker writes each picture to this folder of the app's cache before it gives any, and leaves
 * them there also when it fails at a later one, without saying where. The app never opens them.
 */
function deleteCopies() {
  try {
    new Directory(Paths.cache, 'ImagePicker').delete();
  } catch {
    // There is none, as when the member chose nothing. Or iOS clears it when it needs room.
  }
}
