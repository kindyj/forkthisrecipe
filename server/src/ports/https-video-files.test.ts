import assert from 'node:assert/strict';
import { test } from 'node:test';

import { httpsVideoFiles } from './https-video-files.ts';
import { PageError } from './page-reader.ts';
import type { ResolveHost, SendPageRequest } from './public-request.ts';
import { MAX_VIDEO_BYTES, VideoTooLargeError } from './video-files.ts';

const VIDEO_URL = 'https://scontent-abc1-1.cdninstagram.com/o1/v/reel.mp4?oe=1';
const resolveHost: ResolveHost = async (host) =>
  host.startsWith('inside.') ? ['10.0.0.5'] : host.endsWith('.com') ? ['1.1.1.1'] : [host];

const mp4 = (headers: Record<string, string> = {}, body = 'video') =>
  new Response(body, {
    headers: { 'content-type': 'video/mp4', 'content-length': String(body.length), ...headers },
  });
const redirect = (location: string) => new Response(null, { status: 302, headers: { location } });

const LIMIT = () => AbortSignal.timeout(5000);

/** Opens an address with `answers` in place of the network, one for each request in turn. */
function opening(url: string, ...answers: Response[]) {
  const requests: { url: string; init: Parameters<SendPageRequest>[1] }[] = [];
  const sendRequest: SendPageRequest = async (sent_url, init) => {
    requests.push({ url: sent_url, init });
    return answers.shift() ?? assert.fail(`nothing answers ${sent_url}`);
  };
  return { file: httpsVideoFiles({ sendRequest, resolveHost }).open(url, LIMIT()), requests };
}

for (const url of [
  VIDEO_URL,
  'https://instagram.fabc1-1.fna.fbcdn.net/o1/v/reel.mp4',
  'https://video-abc1-1.xx.fbcdn.net/o1/v/reel.mp4',
]) {
  test(`opens ${new URL(url).hostname}, sending nothing about anybody`, async () => {
    const answers: ResolveHost = async () => ['1.1.1.1'];
    const sent: unknown[] = [];
    const sendRequest: SendPageRequest = async (sent_url, { headers }) => {
      sent.push([sent_url, headers]);
      return mp4();
    };
    const file = await httpsVideoFiles({ sendRequest, resolveHost: answers }).open(url, LIMIT());
    assert.deepEqual([file.size_bytes, file.mime_type], [5, 'video/mp4']);
    assert.equal(await new Response(file.content).text(), 'video');
    assert.deepEqual(sent, [[url, { accept: 'video/mp4', 'user-agent': 'forkthisrecipe' }]]);
  });
}

const REFUSED = [
  VIDEO_URL.replace('https', 'http'),
  VIDEO_URL.replace('.com/', '.com:8443/'),
  VIDEO_URL.replace('//', '//ada:secret@'),
  'https://inside.cdninstagram.com/reel.mp4',
  'https://blog.example.com/reel.mp4',
  'https://notcdninstagram.com/reel.mp4',
  'https://cdninstagram.com.example.com/reel.mp4',
  'https://www.instagram.com/reel.mp4',
  'https://1.1.1.1/reel.mp4',
  'https://169.254.169.254/metadata/instance',
  'https://[::1]/reel.mp4',
  'file:///etc/passwd',
];

for (const url of REFUSED) {
  test(`asks nothing of ${url}`, async () => {
    const { file, requests } = opening(url);
    await assert.rejects(file, PageError);
    assert.deepEqual(requests, []);
  });

  test(`does not follow a video to ${url}`, async () => {
    const { file, requests } = opening(VIDEO_URL, redirect(url));
    await assert.rejects(file, PageError);
    assert.equal(requests.length, 1);
  });
}

test('follows a redirect to another of the same hosts', async () => {
  const { file } = opening(VIDEO_URL, redirect('https://video.cdninstagram.com/b.mp4'), mp4());
  assert.equal((await file).size_bytes, 5);
});

for (const [name, response] of [
  ['a page', mp4({ 'content-type': 'text/html' })],
  ['a video of another kind', mp4({ 'content-type': 'video/webm' })],
  ['no length', mp4({ 'content-length': '' })],
  ['a length that is no number', mp4({ 'content-length': '5, 5' })],
  ['nothing', mp4({}, '')],
  ['a refusal', new Response('No', { status: 403, headers: { 'content-type': 'video/mp4' } })],
] as [string, Response][]) {
  test(`refuses ${name}, and does not read it`, async () => {
    await assert.rejects(opening(VIDEO_URL, response).file, PageError);
    assert.equal(response.bodyUsed || (await response.body?.getReader().read())?.done, true);
  });
}

test('the largest video allowed is opened, and one byte more is not', async () => {
  const sized = (size_bytes: number) => mp4({ 'content-length': String(size_bytes) });
  const largest = await opening(VIDEO_URL, sized(MAX_VIDEO_BYTES)).file;
  assert.equal(largest.size_bytes, MAX_VIDEO_BYTES);
  await assert.rejects(
    opening(VIDEO_URL, sized(MAX_VIDEO_BYTES + 1)).file,
    (error) => error instanceof VideoTooLargeError,
  );
});
