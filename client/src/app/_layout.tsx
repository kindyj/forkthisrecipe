import { Stack, usePathname } from 'expo-router';
import { DarkTheme, DefaultTheme, ThemeProvider } from 'expo-router/react-navigation';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { AppState } from 'react-native';

import { NewBuildNotice } from '@/install';
import { namePage } from '@/landing';
import { signInPlace, TopBar } from '@/navigation';
import { loadKept, useChoice, useServices, useSessionStatus } from '@/services';
import { paintPageBackground, useTheme } from '@/theme';

export default function RootLayout() {
  const services = useServices();
  const { sign_outs } = services;
  const status = useSessionStatus();
  const theme_name = useChoice(services.theme_name);
  const theme = useTheme();
  const is_landing = usePathname() === '/' && status === 'signed_out';

  useEffect(() => {
    void loadKept(services);
  }, [services]);

  useEffect(() => {
    paintPageBackground(theme_name);
  }, [theme_name]);

  useEffect(() => {
    if (status !== 'loading') namePage(is_landing);
  }, [status, is_landing]);

  useEffect(() => {
    void sign_outs.sendAll();
    const listening = AppState.addEventListener('change', (state) => {
      if (state === 'active') void sign_outs.sendAll();
    });
    return () => listening.remove();
  }, [sign_outs]);

  // Which screens there are depends on the session, so nothing is shown until it is known.
  if (status === 'loading') return null;
  const is_signed_in = status === 'signed_in';
  // The router paints its own background behind the screens, pale unless told otherwise.
  const router_theme = theme_name === 'dark' ? DarkTheme : DefaultTheme;

  // A screen outside both guards is open to everybody: home, which to a visitor is the landing page
  // or, on the iPhone, signing in; the public page of a source or a recreation; and those not named
  // here, such as a mailed link's, those Google and Kroger send the browser back to or the privacy
  // policy.
  return (
    <ThemeProvider
      value={{ ...router_theme, colors: { ...router_theme.colors, background: theme.ground } }}
    >
      <StatusBar style={theme_name === 'dark' ? 'light' : 'dark'} />
      <NewBuildNotice />
      <TopBar />
      <Stack
        screenOptions={{ headerShown: false, contentStyle: { backgroundColor: theme.ground } }}
      >
        <Stack.Screen name="index" options={{ title: 'Fork This Recipe' }} />
        <Stack.Protected guard={is_signed_in} redirectTo={signInPlace(services.browser).screen}>
          <Stack.Screen name="add-recipe" options={{ title: 'Add a recipe' }} />
          <Stack.Screen name="recipes/[recipe_id]/index" options={{ title: 'Recipe' }} />
          <Stack.Screen name="recipes/[recipe_id]/cook" options={{ title: 'I cooked this' }} />
          <Stack.Screen name="recipes/[recipe_id]/cookings" options={{ title: 'Cookings' }} />
          <Stack.Screen name="recipes/[recipe_id]/edit" options={{ title: 'Your own version' }} />
          <Stack.Screen
            name="recipes/[recipe_id]/report-mistake"
            options={{ title: 'Report a mistake' }}
          />
          <Stack.Screen name="recipes/[recipe_id]/versions/index" options={{ title: 'Versions' }} />
          <Stack.Screen
            name="recipes/[recipe_id]/versions/[version_id]"
            options={{ title: 'Version' }}
          />
          <Stack.Screen
            name="recipes/[recipe_id]/versions/[version_id]/kroger"
            options={{ title: 'Add to a Kroger cart' }}
          />
          <Stack.Screen name="hidden-sources" options={{ title: 'Hidden pages' }} />
          <Stack.Screen name="recreations/index" options={{ title: 'Recreations' }} />
          <Stack.Screen name="settings" />
        </Stack.Protected>
        <Stack.Protected guard={!is_signed_in} redirectTo="index">
          <Stack.Screen name="sign-in" />
          <Stack.Screen name="sign-up" />
          <Stack.Screen name="forgot-password" />
          <Stack.Screen name="check-your-email" />
        </Stack.Protected>
        <Stack.Screen name="r/[source_id]" options={{ title: 'Recipe' }} />
        <Stack.Screen name="recreations/[recreation_id]" options={{ title: 'Recipe' }} />
      </Stack>
    </ThemeProvider>
  );
}
