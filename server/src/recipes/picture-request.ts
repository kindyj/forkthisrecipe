import {
  base64ByteCount,
  MAX_PICTURE_BYTES,
  MAX_PICTURES,
  MAX_PICTURES_BYTES,
  MAX_WHERE_FROM_LENGTH,
  readPicturesRequestSchema,
} from '@forkthisrecipe/shared';
import type { Request } from 'express';

import { ReplyError } from '../reply-error.ts';
import type { SentPictures } from './adding.ts';

/** The pictures as Base64, which is a third larger, and room for what is sent with them. */
const MAX_BODY_BYTES = (MAX_PICTURES_BYTES / 3) * 4 + 10_000;
export const ARRIVAL_TIMEOUT_MS = 60_000;
/**
 * How many pieces a request may arrive in. A phone's network carries about 1,200 bytes at a time, so
 * the largest request comes in some 13,000, and twice that if each of them is split.
 */
export const MAX_CHUNKS = 32_000;
const FIRST_BUFFER_BYTES = 64 * 1024;

/**
 * How many of the marks `[`, `{`, `,` and `:` a request has at most. Outside its texts: the object
 * and the list, a colon for each of three fields, and the commas between fields and between pictures.
 * Inside them only the note can have any, one for each character: an id and Base64 have none, and
 * neither has an escape such as `\u005b`, nor any byte of a character beyond ASCII.
 */
const MAX_MARKS = 2 + 3 + 2 + (MAX_PICTURES - 1) + MAX_WHERE_FROM_LENGTH;

/** The rest of the request is not read, so the connection cannot be used for another. */
export class UnfinishedRequestError extends ReplyError {}

const NOT_ARRIVED = 'The pictures did not arrive.';
const TOO_LARGE = 'Those pictures are too large together. Send fewer, or smaller ones.';
const NOT_PICTURES = 'That request does not hold pictures as they are sent here.';

/** Reads the pictures a member sent, or answers with what is wrong with them. */
export async function readSentPictures(
  request: Request,
  arrival_timeout_ms = ARRIVAL_TIMEOUT_MS,
): Promise<SentPictures> {
  const body = await readWholeBody(request, AbortSignal.timeout(arrival_timeout_ms));
  const sent = parsePictures(parseJson(body));
  const sizes_bytes = sent.pictures.map(base64ByteCount);
  if (sizes_bytes.some((size_bytes) => size_bytes > MAX_PICTURE_BYTES)) {
    throw new ReplyError(
      413,
      `One of those pictures is too large. Each can have ${MAX_PICTURE_BYTES / 1_000_000} MB.`,
    );
  }
  if (sizes_bytes.reduce((sum, size_bytes) => sum + size_bytes, 0) > MAX_PICTURES_BYTES) {
    throw new ReplyError(413, TOO_LARGE);
  }
  if (!sent.pictures.every(isJpeg)) {
    throw new ReplyError(415, 'One of those is not a JPEG picture, so it cannot be read.');
  }
  return sent;
}

/**
 * Unlike `parseBody` it answers in words for a member: the app shows them, and a member could send
 * what the schema refuses.
 */
function parsePictures(body: unknown): SentPictures {
  const parsed = readPicturesRequestSchema.safeParse(body);
  if (parsed.success) return parsed.data;
  const [issue] = parsed.error.issues;
  const is_size = issue?.code === 'too_big' || issue?.code === 'too_small';
  const field = is_size ? issue.path.join('.') : undefined;
  if (field === 'pictures') {
    throw new ReplyError(400, `A recipe can be read from 1 to ${MAX_PICTURES} pictures.`);
  }
  if (field === 'where_from') {
    const words = `Where it is from can have ${MAX_WHERE_FROM_LENGTH} characters at most.`;
    throw new ReplyError(400, words);
  }
  throw new ReplyError(400, NOT_PICTURES);
}

/** By how it starts, whatever it was called: https://www.w3.org/Graphics/JPEG/itu-t81.pdf, annex B. */
function isJpeg(picture: string): boolean {
  return Buffer.from(picture.slice(0, 4), 'base64').toString('hex') === 'ffd8ff';
}

function parseJson(body: Buffer): unknown {
  try {
    return JSON.parse(body.toString('utf8'));
  } catch {
    return undefined;
  }
}

/**
 * Each value in JSON but the first comes after one of these marks, so they bound how many it makes.
 * Counts no further than one too many. `indexOf` is far faster than looking at each byte here.
 */
function countMarks(chunk: Buffer): number {
  let marks_count = 0;
  for (const mark of [',', ':', '[', '{']) {
    let index = chunk.indexOf(mark);
    while (index >= 0 && marks_count <= MAX_MARKS) {
      marks_count += 1;
      index = chunk.indexOf(mark, index + 1);
    }
  }
  return marks_count;
}

/** One buffer that grows as it is filled. It is never given more than `MAX_BODY_BYTES`. */
function growingBuffer() {
  let buffer = Buffer.allocUnsafe(FIRST_BUFFER_BYTES);
  let size_bytes = 0;
  return {
    append(chunk: Buffer) {
      const needed_bytes = size_bytes + chunk.length;
      if (needed_bytes > buffer.length) {
        const grown_bytes = Math.max(needed_bytes, 2 * buffer.length);
        const larger = Buffer.allocUnsafe(Math.min(grown_bytes, MAX_BODY_BYTES));
        buffer.copy(larger, 0, 0, size_bytes);
        buffer = larger;
      }
      chunk.copy(buffer, size_bytes);
      size_bytes = needed_bytes;
    },
    filled: () => buffer.subarray(0, size_bytes),
  };
}

/**
 * Reads a request's body into one buffer, up to the limits and until `signal` ends it. After most
 * refusals what still comes is let go of and not cut off, or the sender would never read the answer.
 */
function readWholeBody(request: Request, signal: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const body = growingBuffer();
    let size_bytes = 0;
    let marks_count = 0;
    let chunks_count = 0;

    function stop() {
      request.off('data', keep).off('end', finish).off('close', leave);
      signal.removeEventListener('abort', expire);
    }
    function refuse(status: number, message: string) {
      stop();
      request.resume();
      reject(new ReplyError(status, message));
    }
    function breakOff() {
      stop();
      request.pause();
      reject(new UnfinishedRequestError(400, NOT_ARRIVED));
    }
    function keep(chunk: Buffer) {
      chunks_count += 1;
      size_bytes += chunk.length;
      marks_count += countMarks(chunk);
      if (chunks_count > MAX_CHUNKS) breakOff();
      else if (size_bytes > MAX_BODY_BYTES) refuse(413, TOO_LARGE);
      else if (marks_count > MAX_MARKS) refuse(400, NOT_PICTURES);
      else body.append(chunk);
    }
    function finish() {
      stop();
      resolve(body.filled());
    }
    const leave = () => refuse(400, NOT_ARRIVED);
    const expire = () =>
      refuse(400, 'The pictures took too long to arrive. Try again on a better connection.');

    if (Number(request.get('content-length') ?? 0) > MAX_BODY_BYTES) {
      refuse(413, TOO_LARGE);
      return;
    }
    signal.addEventListener('abort', expire, { once: true });
    request.on('data', keep).on('end', finish).on('close', leave);
  });
}
