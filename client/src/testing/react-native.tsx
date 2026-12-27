/**
 * Stands in for `react-native` under tsconfig.test.json. It is react-native-web, which renders in
 * Node, except that `open-screen.tsx` can reach the controls on the page and the app's state.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { AppStateStatus, PressableProps, TextInputProps } from 'react-native';
import { Pressable as WebPressable, TextInput as WebTextInput } from 'react-native-web';

export * from 'react-native-web';

export const shown_buttons = new Set<PressableProps>();
export const shown_inputs = new Set<TextInputProps>();
export const app_state_listeners = new Set<(state: AppStateStatus) => void>();

/** Keeps the props of a control for as long as it is on the page as last rendered. */
function useShown<Props>(shown: Set<Props>, props: Props) {
  useEffect(() => {
    shown.add(props);
    return () => {
      shown.delete(props);
    };
  });
}

export function Pressable(props: PressableProps) {
  useShown(shown_buttons, props);
  return <WebPressable {...props} />;
}

export function TextInput(props: TextInputProps) {
  useShown(shown_inputs, props);
  return <WebTextInput {...props} />;
}

/** The window a screen is shown in, a phone's unless a test says otherwise. */
export const shown_window = {
  size: { width: 390, height: 844, scale: 1, fontScale: 1 },
  listeners: new Set<() => void>(),
  setWidth(width: number) {
    shown_window.size = { ...shown_window.size, width };
    for (const listener of shown_window.listeners) listener();
  },
};

function subscribeToWindow(listener: () => void) {
  shown_window.listeners.add(listener);
  return () => {
    shown_window.listeners.delete(listener);
  };
}

export function useWindowDimensions() {
  const getSize = () => shown_window.size;
  return useSyncExternalStore(subscribeToWindow, getSize, getSize);
}

/** Only says which picture it is: react-native-web fetches one through the browser's `Image`. */
export function Image({ source, alt, resizeMode }: ShownImage) {
  return <img src={source.uri} alt={alt} data-resize-mode={resizeMode} />;
}

interface ShownImage {
  source: { uri: string };
  alt: string;
  resizeMode?: string;
}

/** What an iPhone app handed to the system: the texts to share, and the addresses to open. */
export const handed_over = { shared: [] as string[], opened: [] as string[] };

export const Share = {
  share: async ({ url }: { url: string }) => void handed_over.shared.push(url),
};

export const Linking = {
  openURL: async (address: string) => void handed_over.opened.push(address),
};

export const AppState = {
  currentState: 'active' as AppStateStatus,
  addEventListener(_event: 'change', listener: (state: AppStateStatus) => void) {
    app_state_listeners.add(listener);
    return { remove: () => app_state_listeners.delete(listener) };
  },
};
