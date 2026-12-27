import {
  krogerModalitySchema,
  krogerStoreIdSchema,
  type KrogerModality,
} from '@forkthisrecipe/shared';
import { createContext, useContext, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { createApi, type Api } from '@/api';
import { createSession, type Session, type SessionStatus } from '@/auth/session';
import { createSignOuts, type SignOuts } from '@/auth/sign-outs';
import { browserFor, type Browser } from '@/browser';
import { systemDevice, type Device } from '@/device';
import { newBuildFor, NO_NEW_BUILD, type NewBuild } from '@/install/new-build';
import { createKrogerTripEndHolder, type KrogerTripEndHolder } from '@/kroger/trip-end';
import { createKeptChoice, storageFor, type KeptChoice, type TextStorage } from '@/storage';
import { readThemeName, type ThemeName } from '@/theme/palettes';

export interface Services {
  api: Api;
  session: Session;
  sign_outs: SignOuts;
  device: Device;
  new_build: NewBuild;
  /** The browser the website runs in. The iPhone app has none. */
  browser: Browser | undefined;
  /** Where people open the website, with no slash at the end. Addresses to share start with it. */
  site_url: string;
  /** What the member chose on this device. */
  theme_name: KeptChoice<ThemeName>;
  /**
   * The id of the source somebody wanted to save before they had an account, or '' for none. It is
   * kept on the device because the link in the sign-up mail opens another tab.
   */
  wanted_source_id: KeptChoice<string>;
  /**
   * Kroger's id for the store chosen on this device, or '' for none. The server keeps none. This and
   * the modality are forgotten when the session ends.
   */
  kroger_store_id: KeptChoice<string>;
  kroger_modality: KeptChoice<KrogerModality>;
  /** What the page that finishes a trip to Kroger leaves for the next page to say. */
  kroger_trip_end: KrogerTripEndHolder;
}

// The website calls the origin it was loaded from. The iPhone app has no origin.
const default_base_url = Platform.OS === 'web' ? '' : 'https://forkthisrecipe.com';

interface ServicesOptions {
  base_url: string;
  storage: TextStorage;
  device: Device;
  new_build?: NewBuild;
  browser?: Browser | undefined;
  send?: typeof fetch;
}

export function createServices({
  storage,
  device,
  new_build = NO_NEW_BUILD,
  browser,
  ...options
}: ServicesOptions): Services {
  const session = createSession(storage);
  // An answer means the server can be reached, so it is time to send what is waiting.
  const api = createApi({ ...options, session, onAnswer: () => void sign_outs.sendAll() });
  const sign_outs = createSignOuts({ storage, signOut: api.signOut });
  const kroger_store_id = createKeptChoice<string>({
    storage,
    key: 'kroger_store_id',
    first_value: '',
    read: (text) => krogerStoreIdSchema.safeParse(text).data,
  });
  const kroger_modality = createKeptChoice<KrogerModality>({
    storage,
    key: 'kroger_modality',
    // As Kroger's own is. The page shows it chosen before anything is added.
    first_value: 'PICKUP',
    read: (text) => krogerModalitySchema.safeParse(text).data,
  });
  // Whoever signs in next on this device is not shown the last member's. This is every way a session
  // ends: signing out, deleting the account, and the server refusing it.
  session.subscribe(() => {
    if (session.getStatus() !== 'signed_out') return;
    void kroger_store_id.forget();
    void kroger_modality.forget();
  });
  return {
    api,
    session,
    sign_outs,
    device,
    new_build,
    browser,
    // Asked for on each use: the browser's globals are not there while the site is being built.
    get site_url() {
      return browser?.origin ?? options.base_url;
    },
    theme_name: createKeptChoice<ThemeName>({
      storage,
      key: 'theme',
      first_value: 'dark',
      read: readThemeName,
    }),
    wanted_source_id: createKeptChoice<string>({
      storage,
      key: 'wanted_source_id',
      first_value: '',
      read: (text) => (/^[0-9a-f-]{36}$/.test(text) ? text : undefined),
    }),
    kroger_store_id,
    kroger_modality,
    kroger_trip_end: createKrogerTripEndHolder(),
  };
}

/** Reads what this device kept: the choices first, since the session decides when to show a screen. */
export async function loadKept(services: Services): Promise<void> {
  const { theme_name, wanted_source_id, kroger_store_id, kroger_modality, session } = services;
  await theme_name.load();
  await wanted_source_id.load();
  await kroger_store_id.load();
  await kroger_modality.load();
  await session.load();
}

/** What the screens use to reach the server and the device. A test provides its own. */
export const ServicesContext = createContext(
  createServices({
    base_url: process.env.EXPO_PUBLIC_API_URL ?? default_base_url,
    storage: storageFor(Platform.OS),
    device: systemDevice,
    new_build: newBuildFor(Platform.OS),
    browser: browserFor(Platform.OS),
  }),
);

export function useServices(): Services {
  return useContext(ServicesContext);
}

export function useSessionStatus(): SessionStatus {
  const { session } = useServices();
  return useSyncExternalStore(session.subscribe, session.getStatus, session.getStatus);
}

/** The member's choice now, and again whenever it changes. */
export function useChoice<Value extends string>(choice: KeptChoice<Value>): Value {
  return useSyncExternalStore(choice.subscribe, choice.get, choice.get);
}
