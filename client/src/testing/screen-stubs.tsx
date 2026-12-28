/**
 * Stands in, under tsconfig.test.json, for the packages a screen imports that only run inside an
 * app. React Native itself is replaced there by `react-native.tsx`.
 */
import assert from 'node:assert/strict';

import { useEffect, useSyncExternalStore, type ReactNode } from 'react';

interface LinkProps {
  href: string;
  dismissTo?: boolean;
  children: ReactNode;
  'aria-current'?: 'page';
}

export function Link({ href, dismissTo, children, 'aria-current': current }: LinkProps) {
  return (
    <a href={href} aria-current={current} data-dismiss-to={dismissTo}>
      {children}
    </a>
  );
}

/** The address's parameters and the screen's focus, for a test to set, and where it asked to go. */
export const router_stub = {
  params: {} as Record<string, string | undefined>,
  /** The address of the screen that is open, without its parameters. */
  pathname: '/',
  visited: [] as string[],
  /** How often the open screen has changed its own parameters. */
  changes_count: 0,
  listeners: new Set<() => void>(),
  /** Whether the screen is the one shown, rather than behind another. */
  is_focused: true,
  /** Whether it was shown without `useFocusEffect` hearing of it. See `useFocusEffect` below. */
  is_focus_unheard: false,
  setParams(params: Record<string, string | undefined>) {
    router_stub.params = params;
    for (const listener of router_stub.listeners) listener();
  },
  setFocused(is_focused: boolean, is_focus_unheard = false) {
    Object.assign(router_stub, { is_focused, is_focus_unheard });
    for (const listener of router_stub.listeners) listener();
  },
};

function subscribe(listener: () => void) {
  router_stub.listeners.add(listener);
  return () => {
    router_stub.listeners.delete(listener);
  };
}

/** A new object on every render, as the router's own (expo-router 58.1) is. */
export function useLocalSearchParams() {
  const getParams = () => router_stub.params;
  return { ...useSyncExternalStore(subscribe, getParams, getParams) };
}

export function usePathname() {
  const getPathname = () => router_stub.pathname;
  return useSyncExternalStore(subscribe, getPathname, getPathname);
}

export function useIsFocused() {
  const isFocused = () => router_stub.is_focused;
  return useSyncExternalStore(subscribe, isFocused, isFocused);
}

/**
 * Runs while the screen is focused, except when a `Stack.Protected` guard has just brought it back.
 * The router (expo-router 58.1) then sends the focus event before this has subscribed to it, and
 * still names the old screen when asked, so the effect waits for the next focus.
 */
export function useFocusEffect(effect: () => void | (() => void)) {
  const is_focused = useIsFocused();
  useEffect(() => {
    if (is_focused && !router_stub.is_focus_unheard) return effect();
  }, [effect, is_focused]);
}

const router = {
  /** The screen may be shown again before the router has changed them. */
  setParams(params: Record<string, string | undefined>) {
    router_stub.changes_count += 1;
    // Without an end the test would never finish, and nothing would say which one it was.
    assert.ok(router_stub.changes_count <= 20, 'the screen changes its parameters again and again');
    queueMicrotask(() => router_stub.setParams({ ...router_stub.params, ...params }));
  },
  push: (href: string) => router_stub.visited.push(`push ${href}`),
  dismissTo: (href: string) => router_stub.visited.push(`dismissTo ${href}`),
  replace: (href: string) => router_stub.visited.push(`replace ${href}`),
};

export function useRouter() {
  return router;
}

/** Shows the names of the screens that can be reached, and where the others lead. */
export function Stack({ children }: { children: ReactNode }) {
  return <ul>{children}</ul>;
}

Stack.Screen = function Screen({ name }: { name: string }) {
  return <li>{name}</li>;
};

Stack.Protected = function Protected({
  guard,
  redirectTo,
  children,
}: {
  guard: boolean;
  redirectTo: string;
  children: ReactNode;
}) {
  return guard ? children : <li>blocked, go to {redirectTo}</li>;
};

export function StatusBar() {
  return null;
}

export function useSafeAreaInsets() {
  return { top: 0, right: 0, bottom: 0, left: 0 };
}

export const DarkTheme = { colors: {} };
export const DefaultTheme = { colors: {} };

/** The background the router was last told to paint behind its screens. */
export const router_background = { color: '' };

export function ThemeProvider({
  value,
  children,
}: {
  value: { colors: { background: string } };
  children: ReactNode;
}) {
  useEffect(() => {
    router_background.color = value.colors.background;
  });
  return children;
}
