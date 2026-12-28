import assert from 'node:assert/strict';
import { setImmediate } from 'node:timers/promises';

import { act, type ReactElement, type ReactNode } from 'react';
import type { AppStateStatus, PressableProps, TextInputKeyPressEvent } from 'react-native';
import { createRoot } from 'react-dom/client';
import { renderToStaticMarkup } from 'react-dom/server';

import { createSession } from '@/auth';
import { createServices, loadKept, ServicesContext, type Services } from '@/services';
import type { Browser } from '@/browser';
import type { NewBuild } from '@/install';
import type { Pictures } from '@/pictures';
import type { TextStorage } from '@/storage';
import { findRow, isKeptInViewStyled, isStyled, keptInView, measuredAreas } from './arrangement';
import { memoryStorage } from './memory-storage';
import { app_state_listeners, shown_buttons, shown_inputs, shown_window } from './react-native';
import { recordedServer } from './recorded-server';
import { stillDevice } from './still-device';
import { router_stub } from './screen-stubs';
import {
  focusedLabel,
  sendKey,
  smallContainer,
  type KeyInit,
  type SmallNode,
} from './small-document';
import { smallPictures } from './small-pictures';

interface Opening {
  /** What follows the `#` in the address. */
  fragment?: string;
  /** The address of the screen that is open, for what marks it. */
  pathname?: string;
  /** How wide the window is. A phone's unless given. */
  window_width?: number;
  /** The parts of the screen's own path, such as `recipe_id`. */
  params?: Record<string, string>;
  /** Signs the device in with this token first. */
  token?: string;
  /** What the server answers, in order. */
  replies?: (Response | Error)[];
  /** What answers in place of `replies`. */
  server?: Pick<ReturnType<typeof recordedServer>, 'requests' | 'send'>;
  storage?: TextStorage;
  new_build?: NewBuild;
  /** The device's camera and pictures. Without them it has none. */
  pictures?: Pictures;
  /** Does what a screen before this one did. */
  prepare?: (services: Services) => void;
  /** The browser tab, whose address gives the screen its parameters. Without one it is the iPhone app. */
  browser?: Browser & { address: string };
  /** Leaves loading the session to the screen, as when the app has just been opened. */
  is_app_start?: boolean;
  /** Shows the screen as the router does when a sign-in opens the guard in front of it. */
  is_brought_by_guard?: boolean;
}

/** The widths a screen is tested at: a phone's, and a window's on a desk. */
export const PHONE_WIDTH = 390;
export const DESKTOP_WIDTH = 1440;

let closeLastScreen = () => {};

/** Puts a screen on a page, works its controls, and shows what came of it. */
export async function openScreen(
  screen: ReactElement,
  {
    fragment,
    pathname = '/',
    window_width = PHONE_WIDTH,
    params,
    token,
    replies = [],
    server = recordedServer(...replies),
    storage = memoryStorage(),
    new_build,
    pictures = smallPictures(),
    prepare = () => {},
    browser,
    is_app_start = false,
    is_brought_by_guard = false,
  }: Opening = {},
) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  await settle(closeLastScreen);

  if (token !== undefined) await createSession(storage).start(token);
  const { requests, send } = server;
  const device = stillDevice();
  const services = createServices({
    base_url: 'https://example.test',
    storage,
    device,
    pictures,
    browser,
    send,
    ...(new_build && { new_build }),
  });
  if (!is_app_start) await loadKept(services);
  prepare(services);
  shown_window.setWidth(window_width);
  router_stub.visited.length = 0;
  router_stub.changes_count = 0;
  router_stub.pathname = pathname;
  router_stub.setParams({
    ...params,
    ...(browser && Object.fromEntries(new URL(browser.address).searchParams)),
    ...(fragment !== undefined && { '#': fragment }),
  });
  router_stub.setFocused(true, is_brought_by_guard);

  const container = smallContainer();
  const root = createRoot(container);
  closeLastScreen = () => root.unmount();
  await settle(() =>
    root.render(<ServicesContext.Provider value={services}>{screen}</ServicesContext.Provider>),
  );

  return {
    /** The words on the page now. */
    text: () => container.textContent,
    /** The links on the page now, and where they lead. */
    links: () => container.links,
    /** What the link with these words was given, such as where it opens. */
    attributesOf(label: string) {
      const link = container.all.find(
        ({ nodeName, textContent }) => nodeName === 'A' && textContent === label,
      );
      assert.ok(link, `a link labelled ${label}`);
      return link.attributes;
    },
    /** The words of each heading on the page now. */
    headings: () =>
      container.all
        .filter(({ nodeName }) => /^H[1-6]$/.test(nodeName))
        .map(({ textContent }) => textContent),
    /** The headings themselves. A screen reader says the new words only of one that was there before. */
    headingElements: () => container.all.filter(({ nodeName }) => /^H[1-6]$/.test(nodeName)),
    /** Whether things that start with these words stand beside each other, in this order. */
    hasRow: (...starts: string[]) => findRow(container, starts) !== undefined,
    /** The words of each thing in the row that `hasRow` finds. */
    rowOf: (...starts: string[]) =>
      findRow(container, starts)?.childNodes.map(({ textContent }) => textContent.trim()),
    /** What stays on the page while the rest scrolls. */
    keptInView: () => keptInView(container),
    /** Whether what says exactly these words is given the style. */
    isStyled: (words: string, property: string, value: string) =>
      isStyled(container, words, property, value),
    /** The words of the areas that a height can be measured from. */
    measuredAreas: () => measuredAreas(container),
    /** Whether all that stays on the page is given the style. */
    isKeptInViewStyled: (property: string, value: string) =>
      isKeptInViewStyled(container, property, value),
    /** Makes the window wider or narrower. */
    resize: (width: number) => settle(() => shown_window.setWidth(width)),
    /** The words of the links that are marked as leading to the screen that is open. */
    currentLinks: () =>
      container.all
        .filter(({ attributes }) => attributes.get('aria-current') === 'page')
        .map(({ textContent }) => textContent),
    /** The words of each place a screen reader is told about when it changes. */
    liveWords: () =>
      container.all
        .filter(({ attributes }) => attributes.get('aria-live') === 'polite')
        .map(({ textContent }) => textContent),
    /** The addresses of the pages shown in frames now. */
    frames: () => container.frames,
    /** The pictures on the page now, by the words said in place of each. */
    pictures: () =>
      container.all
        .filter(({ nodeName }) => nodeName === 'IMG')
        .map(({ attributes }) => ({ words: attributes.get('alt'), src: attributes.get('src') })),
    /** How each picture is fitted into its place, where that is said. */
    pictureFits: () =>
      container.all
        .filter(({ nodeName }) => nodeName === 'IMG')
        .map(({ attributes }) => attributes.get('data-resize-mode')),
    /** The frames themselves. One that is made anew starts its page again. */
    frameElements: () => container.all.filter(({ nodeName }) => nodeName === 'IFRAME'),
    requests,
    services,
    session: services.session,
    /** Moves the device's clock on, and lets what waits for it happen. */
    passTime: (duration_ms: number) => settle(() => device.passTime(duration_ms)),
    visited: router_stub.visited,
    /** Puts another screen in front of this one, or takes it away again. */
    setFocused: (is_focused: boolean) => settle(() => router_stub.setFocused(is_focused)),
    /** Waits for what was let go, such as a held answer. */
    catchUp: () => settle(() => {}),
    /** The parameters the router holds now, and would write into the address. */
    params: () => Object.entries(router_stub.params).filter(([, held]) => held !== undefined),
    /** Has the router show the same screen for another address. */
    setParams: (new_params: Record<string, string>) =>
      settle(() => router_stub.setParams(new_params)),
    /** What follows the `#` in the address now. */
    fragment: () => router_stub.params['#'],
    openFragment: (new_fragment: string) =>
      settle(() => router_stub.setParams({ '#': new_fragment })),
    changeAppState: (state: AppStateStatus) =>
      settle(() => app_state_listeners.forEach((listener) => listener(state))),
    field: findField,
    /** Whether a button with this label is on the page. */
    hasButton: (label: string) => findButton(label) !== undefined,
    /** Whether that button takes no press now. `press` does not look: a press may be on its way. */
    isDisabled(label: string) {
      const button = findButton(label);
      assert.ok(button, `a button labelled ${label}`);
      return button.disabled === true;
    },
    /** The label of the control that has the keyboard's focus. */
    focusedLabel,
    /** The radios on the page now, and whether Tab stops at each. */
    radios: () =>
      container.all.filter(isRadio).map((radio) => ({
        label: radio.attributes.get('aria-label') ?? radio.textContent,
        is_tab_stop: radio.attributes.get('tabindex') === '0',
        is_chosen: radio.attributes.get('aria-checked') === 'true',
      })),
    /** Puts the keyboard's focus on the radio with this label. */
    focus(label: string) {
      const radio = container.all.filter(isRadio).find((node) => {
        return (node.attributes.get('aria-label') ?? node.textContent) === label;
      });
      assert.ok(radio, `a radio labelled ${label}`);
      radio.focus();
    },
    /** A real key, sent through react-native-web. Says whether the browser was kept from it. */
    async sendKey(init: KeyInit) {
      let is_kept = false;
      await settle(() => {
        is_kept = sendKey(init);
      });
      return is_kept;
    },
    type(label: string, text: string) {
      const { onChangeText } = findField(label);
      assert.ok(onChangeText, `a field to type in labelled ${label}`);
      return settle(() => onChangeText(text));
    },
    /** Presses a key in a field, and says whether the screen kept it from the browser. */
    async pressKey(label: string, nativeEvent: Partial<KeyboardEvent> & { key: string }) {
      let is_kept = false;
      const event = { nativeEvent, preventDefault: () => void (is_kept = true) };
      const { onKeyPress } = findField(label);
      await settle(() => onKeyPress?.(event as TextInputKeyPressEvent));
      return is_kept;
    },
    /** Presses a key on a focused button, and says whether the screen kept it from the browser. */
    async pressKeyOnButton(label: string, nativeEvent: Partial<KeyboardEvent> & { key: string }) {
      let is_kept = false;
      const event = { nativeEvent, preventDefault: () => void (is_kept = true) };
      const button = findButton(label);
      assert.ok(button, `a button labelled ${label}`);
      await settle(() =>
        button.onKeyDown?.(event as Parameters<NonNullable<PressableProps['onKeyDown']>>[0]),
      );
      return is_kept;
    },
    /** The return key of an iPhone's keyboard, in a field that sends with it. */
    submitField(label: string) {
      const { onSubmitEditing } = findField(label);
      assert.ok(onSubmitEditing, `a field that sends labelled ${label}`);
      return settle(onSubmitEditing as () => void);
    },
    press(label: string) {
      const button = findButton(label);
      assert.ok(button?.onPress, `a button labelled ${label}`);
      // A form's button takes nothing from the press.
      return settle(button.onPress as () => void);
    },
  };
}

const isRadio = ({ attributes }: SmallNode) => attributes.get('role') === 'radio';

function findButton(label: string) {
  return [...shown_buttons].find(
    ({ accessibilityLabel, children }) =>
      accessibilityLabel === label || isLabelled(children, label),
  );
}

/** What a field on the page was given. */
function findField(label: string) {
  const input = [...shown_inputs].find((shown) => shown.accessibilityLabel === label);
  assert.ok(input, `a field labelled ${label}`);
  return input;
}

/** Does something, and waits until the page and the server have caught up with it. */
async function settle(step: () => void) {
  await act(async () => {
    step();
    await setImmediate();
  });
}

function isLabelled(children: unknown, label: string): boolean {
  return renderToStaticMarkup(<>{children as ReactNode}</>).includes(`>${label}<`);
}
