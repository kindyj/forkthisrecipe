import { PageError } from './page-reader.ts';
import { isWithinAny } from './page-site.ts';
import { publicFetch, untilAborted, type PublicFetchOptions } from './public-fetch.ts';
import {
  MAX_VIDEO_BYTES,
  VideoTooLargeError,
  type VideoFile,
  type VideoFiles,
} from './video-files.ts';

/**
 * Where Instagram keeps its videos. All 16 that were looked up on 2026-12-25 were under the first,
 * and its pages let a browser play from the second too.
 */
const VIDEO_HOSTS = ['cdninstagram.com', 'fbcdn.net'];
/** For the whole of the video, not only its first byte. */
const TIMEOUT_MS = 45_000;

const QUESTION = {
  headers: { accept: 'video/mp4', 'user-agent': 'forkthisrecipe' },
  checkHop(url: URL) {
    if (!isWithinAny(url.hostname, VIDEO_HOSTS)) throw new PageError('it is no video host');
  },
};

/** Fetches videos at addresses that strangers' pages give, from Instagram's own hosts only. */
export function httpsVideoFiles({
  timeout_ms = TIMEOUT_MS,
  ...options
}: PublicFetchOptions = {}): VideoFiles {
  const follow = publicFetch(options);
  return {
    async open(url) {
      const signal = AbortSignal.timeout(timeout_ms);
      const { response } = await untilAborted(signal, follow(url, QUESTION, signal));
      try {
        return readHeaders(response);
      } catch (error) {
        await response.body?.cancel();
        throw error;
      }
    },
  };
}

function readHeaders({ status, headers, body }: Response): VideoFile {
  if (status !== 200) throw new PageError(`it answered ${status}`);
  const media_type = headers.get('content-type')?.split(';')[0]?.trim().toLowerCase();
  if (media_type !== 'video/mp4') throw new PageError('it is not an MP4');
  const length = headers.get('content-length') ?? '';
  if (!body || !/^[1-9]\d{0,14}$/.test(length))
    throw new PageError('it does not say how long it is');
  const size_bytes = Number(length);
  if (size_bytes > MAX_VIDEO_BYTES) throw new VideoTooLargeError(`it has ${size_bytes} bytes`);
  return { mime_type: media_type, size_bytes, content: body };
}
