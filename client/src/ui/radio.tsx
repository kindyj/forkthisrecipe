import type { PressableProps } from 'react-native';
import { Pressable } from 'react-native';

import { useServices } from '@/services';

interface RadioProps extends Pick<PressableProps, 'accessibilityLabel' | 'style' | 'children'> {
  is_chosen: boolean;
  onPress: () => void;
}

/** One choice in a `radiogroup`. */
export function Radio({ is_chosen, onPress, ...shown }: RadioProps) {
  const { browser } = useServices();

  /** react-native-web presses a radio on Enter and not on Space, which scrolls the page instead. */
  const chooseOnSpace: NonNullable<PressableProps['onKeyDown']> = (event) => {
    const { key, repeat } = event.nativeEvent;
    if (key !== ' ') return;
    event.preventDefault();
    if (!repeat) onPress();
  };
  return (
    <Pressable
      {...shown}
      role="radio"
      aria-checked={is_chosen}
      onPress={onPress}
      onKeyDown={browser && chooseOnSpace}
    />
  );
}
