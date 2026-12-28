import { MAX_PICTURES } from '@forkthisrecipe/shared';
import { Image, StyleSheet, Text, View } from 'react-native';

import { CameraNotAllowedError, type Picked } from '@/pictures';
import { useServices } from '@/services';
import { useTheme } from '@/theme';
import { Actions, Button, Problem, Quiet, ShownError, Status, useSend } from '@/ui';

export interface ChosenPicture {
  id: string;
  jpeg_base64: string;
}

interface PicturesFieldProps {
  pictures: ChosenPicture[];
  onChange: (change: (pictures: ChosenPicture[]) => ChosenPicture[]) => void;
}

/** The pictures one recipe is to be read from, and the ways to add one or take one away. */
export function PicturesField({ pictures, onChange }: PicturesFieldProps) {
  const { pictures: device_pictures, device } = useServices();
  const theme = useTheme();
  const { is_sending: is_adding, problem, send } = useSend();
  const room_count = MAX_PICTURES - pictures.length;

  const add = (pick: () => Promise<Picked>) =>
    send(async () => {
      const { jpegs_base64, unreadable_count, left_out_count } = await pick().catch(explain);
      const added = jpegs_base64.map((jpeg_base64) => ({ id: device.makeId(), jpeg_base64 }));
      onChange((before) => [...before, ...added]);
      const words = [
        unreadable_count > 0 && UNREADABLE,
        left_out_count > 0 &&
          `One recipe can have ${MAX_PICTURES} pictures. ${left_out_count} more ${left_out_count === 1 ? 'was' : 'were'} left out.`,
      ].filter((line) => line !== false);
      if (words.length > 0) throw new ShownError(words.join(' '));
    });

  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: theme.text }]}>Pictures of the recipe</Text>
      <Quiet>
        {`A cookbook page, a recipe card or a screenshot. Up to ${MAX_PICTURES} pictures of one recipe, with all of its words in sight.`}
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
                label="Remove"
                spoken_label={`Remove picture ${index + 1}`}
                tone="plain"
                onPress={() => onChange((before) => before.filter((picture) => picture.id !== id))}
              />
            </View>
          ))}
        </View>
      )}
      <Status words={is_adding ? 'Opening…' : countWords(pictures.length)} />
      <Problem words={problem} />
      {room_count > 0 && (
        <Actions>
          {device_pictures.hasCamera() && (
            <Button
              label="Take a picture"
              tone="plain"
              is_disabled={is_adding}
              onPress={() => void add(() => device_pictures.take())}
            />
          )}
          <Button
            label="Choose pictures"
            tone="plain"
            is_disabled={is_adding}
            onPress={() => void add(() => device_pictures.choose(room_count))}
          />
        </Actions>
      )}
    </View>
  );
}

const UNREADABLE = 'A file could not be opened as a picture. Use a JPEG, PNG or WebP picture.';

function explain(error: unknown): never {
  if (!(error instanceof CameraNotAllowedError)) throw error;
  throw new ShownError(
    'The app may not use the camera. You can allow it in the iPhone’s Settings, or choose pictures instead.',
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
