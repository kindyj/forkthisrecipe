import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';

import { image_picker_stub, phone_files_stub } from '../testing/index.ts';
import { CameraNotAllowedError, picturesFor } from './index.ts';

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
    assets: [asset('AAAA'), asset(null), asset('BBBB')],
  };
  assert.deepEqual(await phone.choose(3), {
    jpegs_base64: ['AAAA', 'BBBB'],
    unreadable_count: 1,
    left_out_count: 0,
  });
  await phone.choose(1);
  const [several, single] = image_picker_stub.opened.map(({ options }) => options);
  assert.equal(several?.base64, true);
  assert.equal(several?.exif, false);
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

/** Has the picker give pictures, each of which it leaves a file of. */
function pickFiles(...pictures: (string | null)[]) {
  resetPicker();
  phone_files_stub.clear();
  const assets = pictures.map((base64, index) => ({
    ...asset(base64),
    uri: `file:///Caches/ImagePicker/${index}.heic`,
  }));
  for (const { uri } of assets) phone_files_stub.add(uri);
  image_picker_stub.answer = { canceled: false, assets };
}

test('what the iPhone’s picker leaves of a picture is deleted once it is picked', async () => {
  for (const pick of [() => phone.take(), () => phone.choose(4)]) {
    pickFiles('AAAA', null, 'BBBB');
    phone_files_stub.add('file:///Documents/another.jpg');
    assert.deepEqual((await pick()).jpegs_base64, ['AAAA', 'BBBB']);
    assert.deepEqual([...phone_files_stub], ['file:///Documents/another.jpg']);
  }
});

test('a file that cannot be deleted stops neither the pictures nor the other deletions', async () => {
  pickFiles('AAAA', 'BBBB', 'CCCC');
  phone_files_stub.delete('file:///Caches/ImagePicker/1.heic');
  assert.deepEqual((await phone.choose(4)).jpegs_base64, ['AAAA', 'BBBB', 'CCCC']);
  assert.equal(phone_files_stub.size, 0);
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
  const drawn: Size[] = [];
  const createElement = (name: string) => {
    if (name === 'canvas') {
      const canvas = {
        ...{ width: 0, height: 0 },
        getContext: () => ({ fillRect() {}, drawImage() {} }),
        toDataURL() {
          drawn.push({ width: canvas.width, height: canvas.height });
          return `data:image/jpeg;base64,JPEG${drawn.length}`;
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
    jpegs_base64: ['JPEG1', 'JPEG2'],
    unreadable_count: 1,
    left_out_count: 1,
  });
  assert.deepEqual(drawn, [
    { width: 1500, height: 2048 },
    { width: 800, height: 600 },
  ]);
  const [input] = inputs;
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
