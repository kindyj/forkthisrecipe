import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { image_picker_stub, phone_files_stub } from '../testing/index.ts';
import { CameraNotAllowedError, picturesFor, PicturesNotOpenedError } from './index.ts';

const phone = picturesFor('ios');
const website = picturesFor('web');

const asset = (base64: string | null) => ({ uri: 'file:///picture', width: 1, height: 1, base64 });

function resetPicker() {
  Object.assign(image_picker_stub, {
    ...{ is_camera_allowed: true, opened: [], answer: { canceled: true, assets: null } },
  });
}

test('an iPhone’s pictures come as JPEG, in the order chosen, without where they were taken', async () => {
  resetPicker();
  image_picker_stub.answer = {
    canceled: false,
    assets: [asset('AAAA'), asset('BBBB')],
  };
  assert.deepEqual(await phone.choose(3), {
    jpegs_base64: ['AAAA', 'BBBB'],
    unreadable_count: 0,
    left_out_count: 0,
  });
  await phone.choose(1);
  const [several, single] = image_picker_stub.opened.map(({ options }) => options);
  assert.equal(several?.base64, true);
  assert.equal(several?.exif, false);
  assert.equal(several?.quality, 0.3);
  assert.equal(several?.orderedSelection, true);
  assert.deepEqual([several?.allowsMultipleSelection, several?.selectionLimit], [true, 3]);
  assert.equal(single?.allowsMultipleSelection, false);
});

test('the iPhone’s camera opens once the member allows it, and closing it takes nothing', async () => {
  resetPicker();
  assert.equal(phone.hasCamera(), true);
  assert.deepEqual((await phone.take()).jpegs_base64, []);
  assert.deepEqual(
    image_picker_stub.opened.map(({ kind }) => kind),
    ['camera'],
  );
  image_picker_stub.is_camera_allowed = false;
  await assert.rejects(phone.take(), CameraNotAllowedError);
  assert.equal(image_picker_stub.opened.length, 1);
});

/** Has the picker give an answer, after it has written so many files. */
function pickFiles(answer: typeof image_picker_stub.answer, files_count: number) {
  resetPicker();
  phone_files_stub.clear();
  phone_files_stub.add('file:///Caches/another.jpg');
  for (let index = 0; index < files_count; index += 1) {
    phone_files_stub.add(`file:///Caches/ImagePicker/${index}.heic`);
  }
  image_picker_stub.answer = answer;
}

test('what the iPhone’s picker leaves of the pictures is deleted once they are picked', async () => {
  const picked = { canceled: false as const, assets: [asset('AAAA'), asset('BBBB')] };
  for (const pick of [() => phone.take(), () => phone.choose(4)]) {
    pickFiles(picked, 2);
    assert.deepEqual((await pick()).jpegs_base64, ['AAAA', 'BBBB']);
    assert.deepEqual([...phone_files_stub], ['file:///Caches/another.jpg']);
  }
});

test('where the iPhone’s picker fails at one picture, the member is told and no copy is left', async () => {
  const without_base64 = { canceled: false as const, assets: [asset('AAAA'), asset(null)] };
  for (const answer of [new Error('FailedCreatingUIImage'), without_base64]) {
    pickFiles(answer, 1);
    await assert.rejects(phone.choose(4), PicturesNotOpenedError);
    assert.deepEqual([...phone_files_stub], ['file:///Caches/another.jpg']);
  }
});

test('copies that cannot be deleted do not stop the pictures', async () => {
  pickFiles({ canceled: false, assets: [asset('AAAA')] }, 0);
  assert.deepEqual((await phone.choose(4)).jpegs_base64, ['AAAA']);
});

function standIn(context: TestContext, name: string, value: unknown) {
  const own = Object.getOwnPropertyDescriptor(globalThis, name);
  Object.defineProperty(globalThis, name, { value, configurable: true });
  context.after(() => {
    if (own) Object.defineProperty(globalThis, name, own);
    else Reflect.deleteProperty(globalThis, name);
  });
}

type Size = { width: number; height: number };

/** A browser whose chooser gives these files. A size of null is a file it cannot open. */
function standInBrowser(context: TestContext, files: (Size | null)[], ending = 'change') {
  const inputs: Record<string, unknown>[] = [];
  const drawn: (Size & { steps: string[] })[] = [];
  const createElement = (name: string) => {
    if (name === 'canvas') {
      const steps: string[] = [];
      const context_2d = {
        fillStyle: 'black',
        fillRect: (...area: number[]) => void steps.push(`${context_2d.fillStyle} ${area.join()}`),
        drawImage: () => void steps.push('picture'),
      };
      const canvas = {
        ...{ width: 0, height: 0 },
        getContext: () => context_2d,
        // As a browser's, it makes a PNG unless asked for something else.
        toDataURL(type = 'image/png', quality = 0.92) {
          drawn.push({ width: canvas.width, height: canvas.height, steps });
          return `data:${type};base64,${quality} ${drawn.length}`;
        },
      };
      return canvas;
    }
    const listeners = new Map<string, () => void>();
    const input = {
      ...{ style: {}, files: ending === 'change' ? files : [], is_on_page: true },
      setAttribute: (attribute: string, value: string) =>
        void Object.assign(input, { [attribute]: value }),
      addEventListener: (event: string, listener: () => void) =>
        void listeners.set(event, listener),
      click: () => listeners.get(ending)?.(),
      remove: () => void (input.is_on_page = false),
    };
    inputs.push(input);
    return input;
  };
  standIn(context, 'document', { createElement, body: { append() {} } });
  standIn(context, 'createImageBitmap', async (file: Size | null) => {
    if (!file) throw new DOMException('The source image could not be decoded.');
    return { ...file, close() {} };
  });
  return { inputs, drawn };
}

test('the website makes large pictures smaller, keeps small ones, and counts the rest', async (t) => {
  const { inputs, drawn } = standInBrowser(t, [
    { width: 3000, height: 4096 },
    null,
    { width: 800, height: 600 },
    { width: 1, height: 1 },
  ]);
  assert.deepEqual(await website.choose(3), {
    jpegs_base64: ['0.8 1', '0.8 2'],
    unreadable_count: 1,
    left_out_count: 1,
  });
  assert.deepEqual(drawn, [
    // White comes first, for what is see-through in a PNG.
    { width: 1500, height: 2048, steps: ['white 0,0,1500,2048', 'picture'] },
    { width: 800, height: 600, steps: ['white 0,0,800,600', 'picture'] },
  ]);
  const [input] = inputs;
  // Without HEIC, so that Safari turns an iPhone's pictures into JPEG.
  assert.equal(input?.accept, 'image/jpeg,image/png,image/webp');
  assert.deepEqual([input?.multiple, input?.capture, input?.is_on_page], [true, undefined, false]);
});

test('the website asks a phone’s browser for its camera, and closing it gives nothing', async (t) => {
  const { inputs } = standInBrowser(t, [], 'cancel');
  assert.deepEqual((await website.take()).jpegs_base64, []);
  assert.deepEqual([inputs[0]?.multiple, inputs[0]?.capture], [false, 'environment']);
});

test('the website offers its camera where a finger points, not on a computer', (t) => {
  for (const is_touched of [true, false]) {
    standIn(t, 'window', { matchMedia: () => ({ matches: is_touched }) });
    assert.equal(website.hasCamera(), is_touched);
  }
});
