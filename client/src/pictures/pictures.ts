/** The device's camera and the pictures on it. Each picture is given as a JPEG in Base64. */
export interface Pictures {
  /** Whether to offer taking a picture. A computer has no camera to point at a page. */
  hasCamera(): boolean;
  /** Opens the camera. No picture when the member closes it again. */
  take(): Promise<Picked>;
  /** Lets the member choose up to so many pictures, in the order to be read. */
  choose(max_count: number): Promise<Picked>;
}

export interface Picked {
  jpegs_base64: string[];
  /** How many files the browser could not open as a picture. An iPhone gives none at all then. */
  unreadable_count: number;
  /** How many were chosen beyond what was asked for. */
  left_out_count: number;
}

/** The member has not let the app use the camera. */
export class CameraNotAllowedError extends Error {}

/**
 * The iPhone's picker gives none of the pictures when one of them cannot be opened, and does not say
 * which. The website adds the others.
 */
export class PicturesNotOpenedError extends Error {}
