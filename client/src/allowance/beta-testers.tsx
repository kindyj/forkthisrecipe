import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import { useServices } from '@/services';
import {
  Button,
  Form,
  Heading,
  LoadProblem,
  MoreButton,
  Paragraph,
  Problem,
  usePages,
  useSend,
} from '@/ui';

/** For an admin: the addresses with the larger allowance. */
export function BetaTesters() {
  const { api } = useServices();
  const readPage = useCallback(
    async (cursor?: string) => {
      const { beta_testers, next_cursor } = await api.listBetaTesters(cursor);
      return { items: beta_testers, next_cursor };
    },
    [api],
  );
  const { items: beta_testers, problem: load_problem, reload, ...more } = usePages(readPage);
  const { is_sending, problem, send } = useSend();

  return (
    <>
      <Heading>Beta testers</Heading>
      <Paragraph>
        They have more imports. You can add an address before its owner signs up.
      </Paragraph>
      {load_problem && <LoadProblem words={load_problem} onRetry={() => void reload()} />}
      {beta_testers?.length === 0 && <Paragraph>There are none yet.</Paragraph>}
      {beta_testers?.map(({ email }) => (
        <View key={email} style={styles.row}>
          <View style={styles.email}>
            <Paragraph>{email}</Paragraph>
          </View>
          <Button
            label="Remove"
            spoken_label={`Remove ${email}`}
            tone="plain"
            is_disabled={is_sending}
            onPress={() =>
              void send(async () => {
                await api.removeBetaTester(email);
                await reload();
              })
            }
          />
        </View>
      ))}
      <MoreButton {...more} />
      <Problem words={problem} />
      <Form
        // A new form once the address is in the list, so that its field is empty again.
        key={beta_testers?.length}
        fields={[{ name: 'email', label: 'Beta tester’s email address', kind: 'email' }]}
        submit_label="Add beta tester"
        onSubmit={async ({ email }) => {
          await api.addBetaTester(email);
          await reload();
        }}
      />
    </>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  email: { flex: 1 },
});
