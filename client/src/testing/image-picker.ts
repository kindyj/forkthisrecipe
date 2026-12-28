import type { ImagePickerOptions, ImagePickerResult } from 'expo-image-picker';

/** Stands in for `expo-image-picker` under tsconfig.test.json: what it was asked, and its answers. */
export const image_picker_stub = {
  is_camera_allowed: true,
  answer: { canceled: true, assets: null } as ImagePickerResult,
  opened: [] as { kind: 'camera' | 'library'; options: ImagePickerOptions | undefined }[],
};

export const requestCameraPermissionsAsync = async () => ({
  granted: image_picker_stub.is_camera_allowed,
});

export async function launchCameraAsync(options?: ImagePickerOptions) {
  image_picker_stub.opened.push({ kind: 'camera', options });
  return image_picker_stub.answer;
}

export async function launchImageLibraryAsync(options?: ImagePickerOptions) {
  image_picker_stub.opened.push({ kind: 'library', options });
  return image_picker_stub.answer;
}
