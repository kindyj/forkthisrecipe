import assert from 'node:assert/strict';

import { geminiRecipeAi } from '../ports/gemini-recipe-ai.ts';
import type { VideoFile } from '../ports/video-files.ts';
import { PANCAKES } from './recipe-ports.ts';

export const API_KEY = 'not-a-gemini-key-at-all';
export const GOOGLE = 'https://generativelanguage.googleapis.com';
export const UPLOAD_URL = `${GOOGLE}/upload/v1beta/files?upload_id=not-an-upload&upload_protocol=resumable`;

export type Step = 'start' | 'upload' | 'look' | 'ask' | 'delete';
export interface Sent {
  step: Step;
  url: string;
  headers: Headers;
  body: string;
}

export function stepOf(url: string, method = 'GET'): Step {
  if (url === `${GOOGLE}/upload/v1beta/files`) return 'start';
  if (url === UPLOAD_URL) return 'upload';
  if (url.endsWith(':generateContent')) return 'ask';
  return method === 'DELETE' ? 'delete' : 'look';
}

export const fileAs = (name: string, state: string) => ({
  name,
  uri: `${GOOGLE}/v1beta/${name}`,
  state,
});

export const geminiAnswer = () =>
  Response.json({
    candidates: [
      { content: { parts: [{ text: JSON.stringify({ is_recipe: true, ...PANCAKES }) }] } },
    ],
    usageMetadata: { promptTokenCount: 9000, candidatesTokenCount: 70 },
  });

/** Google's file store and model, with the answers of some steps replaced. */
export function google(
  answers: Partial<Record<Step, (sent: Sent) => Response | Promise<Response>>> = {},
) {
  const sent: Sent[] = [];
  const logged: unknown[] = [];
  let name = '';
  const usual: Record<Step, (sent: Sent) => Response> = {
    start: ({ body }) => {
      name = JSON.parse(body).file.name;
      return new Response(null, { headers: { 'x-goog-upload-url': UPLOAD_URL } });
    },
    upload: () => Response.json({ file: fileAs(name, 'PROCESSING') }),
    look: () => Response.json(fileAs(name, 'ACTIVE')),
    ask: geminiAnswer,
    delete: () => Response.json({}),
  };
  const recipe_ai = geminiRecipeAi({
    api_key: API_KEY,
    model_id: 'gemini-test-model',
    log_error: (error) => logged.push(error),
    video_wait_ms: 1,
    sendRequest: async (url, init) => {
      assert.equal(init.redirect, 'error');
      assert.ok(init.signal instanceof AbortSignal);
      const headers = new Headers(init.headers);
      const step = stepOf(url, init.method);
      const body = init.body ? await new Response(init.body).text() : '';
      const request = { step, url, headers, body };
      sent.push(request);
      const usually = usual[step](request);
      return answers[step]?.(request) ?? usually;
    },
  });
  return { recipe_ai, sent, logged, steps: () => sent.map(({ step }) => step) };
}

/** A video, and whether it was let go of. */
export const video = (): VideoFile & { is_closed: boolean } => ({
  mime_type: 'video/mp4',
  size_bytes: 5,
  content: new Blob(['video']).stream(),
  is_closed: false,
  close() {
    this.is_closed = true;
  },
});

/** Longer than any test takes that does not wait for it. */
export const LIMIT = () => AbortSignal.timeout(500);
