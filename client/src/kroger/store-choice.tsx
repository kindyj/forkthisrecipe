import type { KrogerStore } from '@forkthisrecipe/shared';
import { useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useServices } from '@/services';
import { Actions, Button, Card, Paragraph, Problem, ShownError, TextField, useSend } from '@/ui';
import { Choice } from './choice';

interface StoreChoiceProps {
  /** The store kept on this device, or '' for none. */
  store_id: string;
  /** Known only until the page is left, since the device keeps the id alone. */
  store_name: string | undefined;
  /** How the last search went: Kroger may not know the kept store, or not have answered. */
  search_end: 'answered' | 'store_refused' | 'failed';
  /** Undefined takes the store away. */
  onChoose: (store: KrogerStore | undefined) => void;
}

/** Which Kroger store the prices are from, and the ways to choose one, change it or forget it. */
export function StoreChoice({ store_id, store_name, search_end, onChoose }: StoreChoiceProps) {
  const [is_choosing, setIsChoosing] = useState(false);
  const is_refused = search_end === 'store_refused';
  const has_store = store_id !== '' && !is_refused;
  const store_words = store_name ?? 'the Kroger store chosen on this device';
  const goWithout = () => {
    setIsChoosing(false);
    if (store_id !== '') onChoose(undefined);
  };

  return (
    <Card>
      <View style={styles.parts}>
        {is_refused && (
          <Problem words="Kroger does not know the store that was chosen on this device. Choose one again, or carry on without a store." />
        )}
        {has_store && search_end === 'failed' && (
          <Paragraph>
            {`The search was at ${store_words}. You can change the store, or forget it to carry on without a store.`}
          </Paragraph>
        )}
        {has_store && search_end === 'answered' && (
          <Paragraph>
            {`Prices and stock are from ${store_words}. Your cart at Kroger is not told which store this is, so check the store and the prices there.`}
          </Paragraph>
        )}
        {store_id === '' && (
          <Paragraph>
            Choose a Kroger store to see its prices, what it has in stock, and what you can pick up
            or have delivered.
          </Paragraph>
        )}
        {is_choosing && <StoreSearch store_id={store_id} onChoose={onChoose} />}
        <Actions>
          {!is_choosing && (
            <Button
              label={has_store ? 'Change store' : 'Choose a store'}
              tone="plain"
              onPress={() => setIsChoosing(true)}
            />
          )}
          {is_choosing && has_store && (
            <Button label="Keep this store" tone="plain" onPress={() => setIsChoosing(false)} />
          )}
          {!is_choosing && has_store && (
            <Button label="Forget this store" tone="plain" onPress={goWithout} />
          )}
          {!has_store && (is_choosing || is_refused) && (
            <Button label="Carry on without a store" tone="plain" onPress={goWithout} />
          )}
        </Actions>
      </View>
    </Card>
  );
}

/** The ZIP code is in the field alone, and gone with it. */
function StoreSearch({ store_id, onChoose }: Pick<StoreChoiceProps, 'store_id' | 'onChoose'>) {
  const { api } = useServices();
  const zip_code = useRef('');
  const [stores, setStores] = useState<KrogerStore[]>();
  const { is_sending, problem, send } = useSend();

  const search = () =>
    send(async () => {
      setStores(undefined);
      const typed = zip_code.current.trim();
      if (!/^\d{5}$/.test(typed)) throw new ShownError('Enter a ZIP code of 5 digits.');
      setStores((await api.findKrogerStores({ zip_code: typed })).stores);
    });

  return (
    <>
      <TextField
        label="ZIP code"
        hint="It is sent to Kroger for this search. Only the store you choose is kept, on this device."
        inputMode="numeric"
        onChangeText={(text) => {
          zip_code.current = text;
        }}
        onSubmitEditing={() => void search()}
      />
      <Problem words={problem} />
      <Button label="Find stores" is_disabled={is_sending} onPress={() => void search()} />
      {stores?.length === 0 && (
        <Paragraph>Kroger lists no store within 25 miles of that ZIP code.</Paragraph>
      )}
      {stores !== undefined && stores.length > 0 && (
        <View role="radiogroup" aria-label="Stores" style={styles.choices}>
          {stores.map((store) => {
            const lines = [store.chain, store.address_parts.join(', ')].filter(
              (line) => line !== null && line !== '',
            ) as string[];
            return (
              <Choice
                key={store.id}
                spoken_label={[store.name, ...lines].join(', ')}
                words={store.name}
                more_words={lines}
                is_chosen={store.id === store_id}
                onPress={() => onChoose(store)}
              />
            );
          })}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({ parts: { gap: 14 }, choices: { gap: 8 } });
