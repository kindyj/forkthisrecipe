// react-native-web ships no types, and offers the parts of React Native the screens use.
declare module 'react-native-web' {
  export * from 'react-native';
  /** With its own way to read the sheet it writes. */
  export const StyleSheet: typeof import('react-native').StyleSheet & {
    getSheet(): { id: string; textContent: string };
  };
}
