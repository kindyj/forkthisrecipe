import {
  base64ByteCount,
  MAX_PICTURE_BYTES,
  MAX_PICTURES_BYTES,
  readPicturesRequestSchema,
} from '@forkthisrecipe/shared';
import type { Request } from 'express';

import { parseBody, ReplyError } from '../reply-error.ts';
import type { SentPictures } from './adding.ts';

/** The pictures as Base64, which is a third larger, and room for what is sent with them. */
const MAX_BODY_BYTES = (MAX_PICTURES_BYTES / 3) * 4 + 10_000;
export const ARRIVAL_TIMEOUT_MS = 60_000;

const TOO_LARGE = 'Those pictures are too large together. Send fewer, or smaller ones.';

/** Reads the pictures a member sent, or answers with what is wrong with them. */
export async function readSentPictures(
  request: Request,
  arrival_timeout_ms = ARRIVAL_TIMEOUT_MS,
): Promise<SentPictures> {
  const body = await readWholeBody(request, AbortSignal.timeout(arrival_timeout_ms));
  const sent = parseBody(readPicturesRequestSchema, parseJson(body));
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
 * Collects a request's body in memory, up to the limit and until `signal` ends it. After a refusal
 * what still comes is let go of and not cut off, or the sender would never read the answer.
 */
function readWholeBody(request: Request, signal: AbortSignal): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size_bytes = 0;

    function stop() {
      request.off('data', keep).off('end', finish).off('close', leave);
      signal.removeEventListener('abort', expire);
    }
    function refuse(status: number, message: string) {
      stop();
      request.resume();
      reject(new ReplyError(status, message));
    }
    function keep(chunk: Buffer) {
      size_bytes += chunk.length;
      if (size_bytes > MAX_BODY_BYTES) refuse(413, TOO_LARGE);
      else chunks.push(chunk);
    }
    function finish() {
      stop();
      resolve(Buffer.concat(chunks));
    }
    const leave = () => refuse(400, 'The pictures did not arrive.');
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
