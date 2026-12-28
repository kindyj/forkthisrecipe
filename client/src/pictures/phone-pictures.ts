import { File } from 'expo-file-system';
import {
  launchCameraAsync,
  launchImageLibraryAsync,
  requestCameraPermissionsAsync,
  type ImagePickerOptions,
  type ImagePickerResult,
} from 'expo-image-picker';

import { CameraNotAllowedError, type Picked, type Pictures } from './pictures';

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
    return toPicked(await launchCameraAsync(OPTIONS));
  },
  // The system's own chooser gives the app only what the member picks, so it needs no permission.
  choose: async (max_count) =>
    toPicked(
      await launchImageLibraryAsync({
        ...OPTIONS,
        // A limit of 1 means one only where several are not asked for.
        allowsMultipleSelection: max_count > 1,
        selectionLimit: max_count,
        orderedSelection: true,
      }),
    ),
};

function toPicked({ assets }: ImagePickerResult): Picked {
  const pictures = (assets ?? []).map(({ base64 }) => base64);
  for (const { uri } of assets ?? []) deleteCopy(uri);
  const jpegs_base64 = pictures.filter((base64) => typeof base64 === 'string');
  return {
    jpegs_base64,
    unreadable_count: pictures.length - jpegs_base64.length,
    left_out_count: 0,
  };
}

/**
 * The picker writes each picture to the app's cache folder as well. The app has it as Base64 by now
 * and never opens that file, so it goes at once, whatever becomes of the picture.
 */
function deleteCopy(uri: string) {
  try {
    new File(uri).delete();
  } catch {
    // The picture is no worse for it, and iOS clears the folder when it needs room.
  }
}
