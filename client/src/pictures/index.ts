import { phonePictures } from './phone-pictures';
import type { Pictures } from './pictures';
import { webPictures } from './web-pictures';

export {
  CameraNotAllowedError,
  PicturesNotOpenedError,
  type Picked,
  type Pictures,
} from './pictures';

/** The camera and pictures of the device the app runs on, given its `Platform.OS`. */
export function picturesFor(platform: string): Pictures {
  return platform === 'web' ? webPictures : phonePictures;
}
