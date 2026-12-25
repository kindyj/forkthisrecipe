import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';

import { z } from 'zod';

import { readBoundedJson } from './bounded-body.ts';
import {
  GEMINI_ORIGIN,
  geminiFailure,
  MAX_ANSWER_BYTES,
  refusalReason,
} from './gemini-failures.ts';
import { failureName, type SendRequest } from './send-request.ts';
import type { VideoFile } from './video-files.ts';

const START_URL = `${GEMINI_ORIGIN}/upload/v1beta/files`;
const FILES_START = `${GEMINI_ORIGIN}/v1beta/`;
const DELETE_TIMEOUT_MS = 5_000;

const nameSchema = z.string().regex(/^files\/[a-z0-9-]{1,40}$/);
const fileSchema = z.object({
  name: nameSchema,
  uri: z.string().startsWith(`${FILES_START}files/`),
  state: z.string(),
});
const uploadSchema = z.object({ file: z.unknown() });
const namedSchema = z.object({ file: z.object({ name: nameSchema }) });
type GeminiFile = z.infer<typeof fileSchema>;

/** A file to delete. Whether it is known to be stored tells a failure from there being none. */
interface Copy {
  name: string;
  is_stored: boolean;
}

interface GeminiFilesOptions {
  api_key: string;
  sendRequest: SendRequest;
  log_error: (error: unknown) => void;
  /** How long to wait before looking again whether a video is ready. */
  video_wait_ms: number;
}

/**
 * Lends Gemini a video through its Files API, by the protocol of
 * https://ai.google.dev/gemini-api/docs/files. The video passes through and is never held whole.
 */
export function geminiFiles({
  api_key,
  sendRequest,
  log_error,
  video_wait_ms,
}: GeminiFilesOptions) {
  const key_header = { 'x-goog-api-key': api_key };

  async function send(url: string, init: RequestInit & { signal: AbortSignal }): Promise<Response> {
    let response: Response;
    try {
      response = await sendRequest(url, { ...init, redirect: 'error' });
    } catch (error) {
      throw geminiFailure(`its files could not be reached (${failureName(error)})`);
    }
    if (!response.ok) throw geminiFailure(await refusalReason(response, init.signal));
    return response;
  }

  /** Gives the address to upload to, which works without the key and so is a secret too. */
  async function start(name: string, video: VideoFile, signal: AbortSignal): Promise<string> {
    const response = await send(START_URL, {
      method: 'POST',
      headers: {
        ...key_header,
        'content-type': 'application/json',
        'x-goog-upload-protocol': 'resumable',
        'x-goog-upload-command': 'start',
        'x-goog-upload-header-content-length': String(video.size_bytes),
        'x-goog-upload-header-content-type': video.mime_type,
      },
      body: JSON.stringify({ file: { name } }),
      signal,
    });
    await response.body?.cancel();
    const upload_url = response.headers.get('x-goog-upload-url') ?? '';
    if (URL.parse(upload_url)?.origin !== GEMINI_ORIGIN) {
      throw geminiFailure('it gave no address to upload to');
    }
    return upload_url;
  }

  /** Uploads the video, which is stored once there is an answer. */
  function upload(url: string, video: VideoFile, signal: AbortSignal): Promise<Response> {
    return send(url, {
      method: 'POST',
      headers: {
        // `fetch` fails if the video turns out shorter. It sends no more than this of a longer one,
        // and then fails, succeeds or waits for `signal`, by when the rest comes (Node 22.13).
        'content-length': String(video.size_bytes),
        'x-goog-upload-offset': '0',
        'x-goog-upload-command': 'upload, finalize',
      },
      body: video.content,
      duplex: 'half',
      signal,
    });
  }

  /** Gives undefined for an answer that is no JSON. */
  function readAnswer(response: Response, signal: AbortSignal): Promise<unknown> {
    return readBoundedJson(response, MAX_ANSWER_BYTES, signal).catch((error: unknown) => {
      throw geminiFailure(`its answer about the video broke off (${failureName(error)})`);
    });
  }

  async function untilReady(uploaded: GeminiFile, signal: AbortSignal): Promise<GeminiFile> {
    let file = uploaded;
    while (file.state !== 'ACTIVE') {
      if (file.state === 'FAILED') throw geminiFailure('it could not process the video');
      await wait(video_wait_ms, undefined, { signal }).catch((error: unknown) => {
        throw geminiFailure(`the video was not ready in time (${failureName(error)})`);
      });
      const response = await send(FILES_START + uploaded.name, { headers: key_header, signal });
      file = parseFile(await readAnswer(response, signal));
    }
    return file;
  }

  /** Deletes the copy. Google deletes one that is left after 48 hours. */
  async function remove({ name, is_stored }: Copy): Promise<void> {
    const signal = AbortSignal.timeout(DELETE_TIMEOUT_MS);
    try {
      const response = await sendRequest(FILES_START + name, {
        method: 'DELETE',
        headers: key_header,
        redirect: 'error',
        signal,
      });
      // Google may answer either for a file that it does not have.
      const is_missing = response.status === 403 || response.status === 404;
      if (response.ok || (is_missing && !is_stored)) await response.body?.cancel();
      else log_error(notDeleted(await refusalReason(response, signal)));
    } catch (error) {
      log_error(notDeleted(failureName(error)));
    }
  }

  return {
    /** Lends a video for as long as `use` takes, and then deletes the copy whatever happened. */
    async lend<T>(
      video: VideoFile,
      signal: AbortSignal,
      use: (file_uri: string) => Promise<T>,
    ): Promise<T> {
      // A name of our own, so that the copy can be deleted when the answer to its upload is lost.
      const name = `files/${randomUUID()}`;
      let copies: Copy[] = [];
      try {
        const upload_url = await start(name, video, signal);
        copies = [{ name, is_stored: false }];
        const response = await upload(upload_url, video, signal);
        copies = [{ name, is_stored: true }];
        const answer = await readAnswer(response, signal);
        copies = copiesOf(name, answer);
        const uploaded = parseFile(uploadSchema.safeParse(answer).data?.file);
        video.close();
        return await use((await untilReady(uploaded, signal)).uri);
      } finally {
        // First, since a failed upload leaves the video coming.
        video.close();
        await Promise.all(copies.map(remove));
      }
    },
  };
}

/** What is at Google after an upload: a file of the name asked for, unless it chose another. */
function copiesOf(asked_name: string, answer: unknown): Copy[] {
  const name = namedSchema.safeParse(answer).data?.file.name ?? asked_name;
  const stored = { name, is_stored: true };
  return name === asked_name ? [stored] : [stored, { name: asked_name, is_stored: false }];
}

function parseFile(answer: unknown): GeminiFile {
  const file = fileSchema.safeParse(answer);
  if (!file.success) throw geminiFailure('its answer about the video could not be read');
  return file.data;
}

function notDeleted(reason: string): Error {
  return new Error(`A video was not deleted from Gemini, which does so in 48 hours: ${reason}.`);
}
