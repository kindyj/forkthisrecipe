import { MAX_PICTURES } from '@forkthisrecipe/shared';
import { useRef } from 'react';
import { Image, StyleSheet, Text, View, type HostInstance } from 'react-native';

import { useServices } from '@/services';
import { useTheme } from '@/theme';
import { Actions, Button, Problem, Quiet, Status } from '@/ui';
import type { ChosenPictures } from './use-chosen-pictures';

interface PicturesFieldProps {
  chosen: ChosenPictures;
  /** While they are sent they stay as they are. */
  is_sending: boolean;
}

/** The pictures one recipe is to be read from, and the ways to add one or take one away. */
export function PicturesField({ chosen, is_sending }: PicturesFieldProps) {
  const { pictures: device_pictures } = useServices();
  const theme = useTheme();
  const { pictures, is_opening } = chosen;
  const is_disabled = is_opening || is_sending;
  const remove_buttons = useRef(new Map<string, HostInstance | null>());
  const choose_button = useRef<HostInstance>(null);

  /** The button pressed goes with its picture, so the keyboard's focus moves on to another first. */
  const remove = (id: string, index: number) => {
    const neighbour = pictures[index + 1] ?? pictures[index - 1];
    const next = neighbour ? remove_buttons.current.get(neighbour.id) : choose_button.current;
    next?.focus();
    chosen.remove(id);
  };

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.text }]}>Pictures of the recipe or the dish</Text>
      <Quiet>
        {`A cookbook page, a recipe card or a screenshot. Up to ${MAX_PICTURES} pictures of one recipe, with all of its words in sight. Or a dish you would like to make.`}
      </Quiet>
      {pictures.length > 0 && (
        <View style={styles.row}>
          {pictures.map(({ id, jpeg_base64 }, index) => (
            <View key={id} style={styles.chosen}>
              <Image
                source={{ uri: `data:image/jpeg;base64,${jpeg_base64}` }}
                alt={`Picture ${index + 1}`}
                aria-label={`Picture ${index + 1}`}
                resizeMode="contain"
                style={[styles.picture, { backgroundColor: theme.raised }]}
              />
              <Button
                ref={(button) => {
                  remove_buttons.current.set(id, button);
                  return () => void remove_buttons.current.delete(id);
                }}
                label="Remove"
                spoken_label={`Remove picture ${index + 1}`}
                tone="plain"
                is_disabled={is_disabled}
                onPress={() => remove(id, index)}
              />
            </View>
          ))}
        </View>
      )}
      <Status words={is_opening ? 'Opening…' : countWords(pictures.length)} />
      <Problem words={chosen.problem} />
      {chosen.room_count > 0 && (
        <Actions>
          {device_pictures.hasCamera() && (
            <Button
              label="Take a picture"
              tone="plain"
              is_disabled={is_disabled}
              onPress={() => void chosen.take()}
            />
          )}
          <Button
            ref={choose_button}
            label="Choose pictures"
            tone="plain"
            is_disabled={is_disabled}
            onPress={() => void chosen.choose()}
          />
        </Actions>
      )}
    </View>
  );
}

function countWords(count: number): string {
  if (count === 0) return 'No pictures yet.';
  const words = count === 1 ? '1 picture.' : `${count} pictures.`;
  return count === MAX_PICTURES ? `${words} That is as many as one recipe can have.` : words;
}

const styles = StyleSheet.create({
  field: { gap: 10 },
  label: { fontSize: 17 },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 14 },
  chosen: { width: 140, gap: 8 },
  picture: { width: 140, height: 180, borderRadius: 8 },
});
