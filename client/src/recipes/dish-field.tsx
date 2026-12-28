import type { TextInputKeyPressEvent } from 'react-native';

import { useServices } from '@/services';
import { TextField } from '@/ui';

interface DishFieldProps {
  value: string;
  is_sending: boolean;
  onChange: (dish_text: string) => void;
  onSubmit: () => void;
}

/** Enter sends it, as in a field of one line. */
export function DishField({ value, is_sending, onChange, onSubmit }: DishFieldProps) {
  const { browser } = useServices();

  /** In a field of several lines react-native-web sends on Enter only if it takes the focus away too. */
  const sendOnEnter = (event: TextInputKeyPressEvent) => {
    const { key, shiftKey, isComposing, keyCode, repeat } =
      event.nativeEvent as Partial<KeyboardEvent>;
    // Enter also ends the writing of a character from several keys, which Safari tells by the 229.
    if (key !== 'Enter' || shiftKey || isComposing || keyCode === 229) return;
    event.preventDefault();
    // A key that is held down would send again after each refusal.
    if (!repeat) onSubmit();
  };
  return (
    <TextField
      label="Dish"
      hint="Its name, and who makes it if it is from a restaurant or a brand. If you have the recipe, use “Paste text” instead."
      // A field of one line would join the lines of a recipe pasted here, and hide that it is one.
      multiline
      is_short
      value={value}
      editable={!is_sending}
      onChangeText={onChange}
      // The iPhone's keyboard.
      submitBehavior="submit"
      onSubmitEditing={onSubmit}
      onKeyPress={browser && sendOnEnter}
    />
  );
}
