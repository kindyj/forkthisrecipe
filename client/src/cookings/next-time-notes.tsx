import type { OpenNextTimeNote } from '@forkthisrecipe/shared';
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useServices } from '@/services';
import {
  Actions,
  Button,
  Card,
  CardGrid,
  Heading,
  Paragraph,
  Problem,
  Quiet,
  showDay,
  Status,
  useSend,
} from '@/ui';

/** How long a note that was put away can be brought back with one press. */
const UNDO_PERIOD_MS = 10_000;

interface PutAway {
  cooking_id: string;
  state: 'done' | 'dismissed';
}

interface NextTimeNotesProps {
  notes: readonly OpenNextTimeNote[];
  /** How many are open in all, which may be more than there are here. */
  open_count: number;
  /** Reads the recipe again. */
  onChange: () => Promise<void>;
}

/** What the household wanted to try next time, each until it is done or dismissed. */
export function NextTimeNotes({ notes, open_count, onChange }: NextTimeNotesProps) {
  const { api, device } = useServices();
  const { is_sending, problem, send } = useSend();
  const [put_away, setPutAway] = useState<PutAway>();

  useEffect(() => {
    if (put_away) return device.every(UNDO_PERIOD_MS, () => setPutAway(undefined));
  }, [device, put_away]);

  const putAway = (cooking_id: string, state: PutAway['state']) =>
    void send(async () => {
      await api.setNextTimeState(cooking_id, state);
      setPutAway({ cooking_id, state });
      await onChange();
    });
  const undo = ({ cooking_id }: PutAway) =>
    void send(async () => {
      await api.setNextTimeState(cooking_id, 'open');
      setPutAway(undefined);
      await onChange();
    });
  const put_away_words = put_away?.state === 'done' ? 'Marked as done.' : 'Dismissed.';

  return (
    <>
      {notes.length > 0 && <Heading>To try this time</Heading>}
      {notes.length > 0 && (
        <CardGrid across={2}>
          {notes.map(({ cooking_id, next_time_note, cooked_at_ms, utc_offset_mins }) => (
            <Card key={cooking_id} is_in_grid>
              <Paragraph>{next_time_note}</Paragraph>
              <Quiet>{`From ${showDay(cooked_at_ms, utc_offset_mins)}`}</Quiet>
              <View style={styles.row}>
                <View style={styles.choice}>
                  <Button
                    label="Done"
                    spoken_label={`Done: ${next_time_note}`}
                    tone="plain"
                    is_disabled={is_sending}
                    onPress={() => putAway(cooking_id, 'done')}
                  />
                </View>
                <View style={styles.choice}>
                  <Button
                    label="Dismiss"
                    spoken_label={`Dismiss: ${next_time_note}`}
                    tone="plain"
                    is_disabled={is_sending}
                    onPress={() => putAway(cooking_id, 'dismissed')}
                  />
                </View>
              </View>
            </Card>
          ))}
        </CardGrid>
      )}
      {open_count > notes.length && (
        <Quiet>{`${open_count - notes.length} more with the cookings.`}</Quiet>
      )}
      <Status words={put_away && put_away_words} />
      {put_away && (
        <Actions>
          <Button
            label="Undo"
            tone="plain"
            is_disabled={is_sending}
            onPress={() => undo(put_away)}
          />
        </Actions>
      )}
      <Problem words={problem} />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8, marginTop: 4 },
  choice: { flex: 1 },
});
