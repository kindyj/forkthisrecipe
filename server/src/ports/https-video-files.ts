import { isWithinAny } from './host-names.ts';
import { PageError } from './page-reader.ts';
import { publicFetch, untilAborted, type PublicFetchOptions } from './public-fetch.ts';
import {
  MAX_VIDEO_BYTES,
  VideoTooLargeError,
  type VideoFile,
  type VideoFiles,
} from './video-files.ts';

/**
 * Where Instagram and Facebook keep their videos. All 16 of Instagram's that were looked up on
 * 2026-12-25 were under the first, and its pages let a browser play from the second too. All 29 of
 * Facebook's were under the second.
 */
const VIDEO_HOSTS = ['cdninstagram.com', 'fbcdn.net'];

const QUESTION = {
  headers: { accept: 'video/mp4', 'user-agent': 'forkthisrecipe' },
  checkHop(url: URL) {
    if (!isWithinAny(url.hostname, VIDEO_HOSTS)) throw new PageError('it is no video host');
  },
};

/** Fetches videos at addresses that strangers' pages give, from Meta's own hosts only. */
export function httpsVideoFiles(options: PublicFetchOptions = {}): VideoFiles {
  const follow = publicFetch(options);
  return {
    async open(url, signal) {
      const ending = new AbortController();
      const end = () => ending.abort(signal.reason);
      if (signal.aborted) end();
      signal.addEventListener('abort', end, { once: true });
      const close = () => {
        signal.removeEventListener('abort', end);
        ending.abort();
      };
      try {
        const fetching = follow(url, QUESTION, ending.signal);
        const { response } = await untilAborted(ending.signal, fetching);
        return { ...(await readHeaders(response)), close };
      } catch (error) {
        close();
        throw error;
      }
    },
  };
}

async function readHeaders(response: Response): Promise<Omit<VideoFile, 'close'>> {
  try {
    return checkHeaders(response);
  } catch (error) {
    await response.body?.cancel();
    throw error;
  }
}

function checkHeaders({ status, headers, body }: Response): Omit<VideoFile, 'close'> {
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
