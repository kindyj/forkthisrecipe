import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { Button } from './button';
import { Paragraph } from './page';
import { Problem } from './problem';
import { useSend } from './use-send';

interface QuestionProps {
  /** What happens, said before the member confirms. */
  warning: string;
  confirm_label: string;
  /** What a screen reader says, where `confirm_label` alone does not tell one from the next. */
  spoken_confirm_label?: string;
  keep_label: string;
  /** What it throws is shown. `close` puts the asking button back. */
  onConfirm: (close: () => void) => Promise<void>;
}

interface ConfirmedActionProps extends QuestionProps {
  ask_label: string;
  /** What a screen reader says, where `ask_label` alone does not tell one from the next. */
  spoken_label?: string;
}

/** A button that says what it will do, and does it only on a second press. */
export function ConfirmedAction({ ask_label, spoken_label, ...question }: ConfirmedActionProps) {
  const [is_asking, setIsAsking] = useState(false);

  if (!is_asking) {
    return (
      <Button
        label={ask_label}
        spoken_label={spoken_label}
        tone="plain"
        onPress={() => setIsAsking(true)}
      />
    );
  }
  return <Question {...question} close={() => setIsAsking(false)} />;
}

/** The warning and its two answers. What went wrong is forgotten when it closes. */
function Question(props: QuestionProps & { close: () => void }) {
  const { warning, confirm_label, spoken_confirm_label, keep_label, onConfirm, close } = props;
  const { is_sending, problem, send } = useSend();

  return (
    <>
      <Paragraph>{warning}</Paragraph>
      <View style={styles.confirm}>
        <Problem words={problem} />
        <Button
          label={confirm_label}
          spoken_label={spoken_confirm_label}
          tone="danger"
          is_disabled={is_sending}
          onPress={() => void send(() => onConfirm(close))}
        />
      </View>
      {/* Closing now would hide a refusal, and the request would go through all the same. */}
      <Button label={keep_label} tone="plain" is_disabled={is_sending} onPress={close} />
    </>
  );
}

const styles = StyleSheet.create({ confirm: { gap: 14 } });
