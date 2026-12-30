import type { Browser } from '@/browser';
import { useServices } from '@/services';
import { TextLink } from '@/ui';

/**
 * Where a visitor signs in, given the browser or, in the iPhone app, none. The website has a screen
 * for it. The app's home is that screen already, so there is no second one to open.
 */
export function signInPlace(browser: Browser | undefined) {
  return browser
    ? ({ screen: 'sign-in', href: '/sign-in' } as const)
    : ({ screen: 'index', href: '/' } as const);
}

export function SignInLink({ children }: { children: string }) {
  const { browser } = useServices();
  return (
    // Home is below every other screen, so the iPhone app closes them on the way there.
    <TextLink href={signInPlace(browser).href} dismissTo={!browser}>
      {children}
    </TextLink>
  );
}
