import type { Recipe, ReportMistakeReply, Source } from '@forkthisrecipe/shared';
import { useCallback, useState } from 'react';

import { AllowanceLine, useAllowance } from '@/allowance';
import { useRecipe } from '@/recipe-content';
import { useServices } from '@/services';
import {
  Actions,
  Button,
  ChoiceRow,
  LoadingPage,
  Page,
  Paragraph,
  Problem,
  Quiet,
  Status,
  TextField,
  useLoaded,
  useMadeId,
  useSend,
} from '@/ui';
import { EMPTY_MISTAKE, readMistake, type MistakeDraft } from './mistake-draft';

const TITLE = 'Report a mistake';
const KINDS = [
  { value: 'missed_ingredient', label: 'An ingredient is missing' },
  { value: 'wrong_amount', label: 'An amount is wrong' },
] as const;

interface WayBack {
  href: `/recipes/${string}`;
  label: string;
}

/** Tells the site that it read a source wrong. */
export function ReportMistakeScreen() {
  const { recipe_id, recipe, problem, reload } = useRecipe();
  const way_back = { href: `/recipes/${recipe_id}`, label: 'Back to the recipe' } as const;
  const page = { title: TITLE, way_back, wide_width: 'form' } as const;

  if (!recipe) return <LoadingPage {...page} problem={problem} onRetry={() => void reload()} />;
  if (!recipe.source || recipe.source.is_hidden) {
    return (
      <Page {...page}>
        <Paragraph>
          There is no shared recipe to correct here. Use “Fork it” to change your own.
        </Paragraph>
      </Page>
    );
  }
  return <ReportOnSource recipe={recipe} source_id={recipe.source.source_id} way_back={way_back} />;
}

interface ReportOnSourceProps {
  recipe: Recipe;
  source_id: string;
  way_back: WayBack;
}

function ReportOnSource({ recipe, source_id, way_back }: ReportOnSourceProps) {
  const { api } = useServices();
  const load = useCallback(() => api.getSource(source_id), [api, source_id]);
  const { loaded: source, problem, reload } = useLoaded(load);
  const [reported, setReported] = useState<ReportMistakeReply>();

  if (reported) {
    return (
      <Page title="Reported" way_back={way_back} wide_width="form">
        <Paragraph>{reported.message}</Paragraph>
      </Page>
    );
  }
  if (!source) {
    const waiting = { title: TITLE, way_back, wide_width: 'form', problem } as const;
    return <LoadingPage {...waiting} onRetry={() => void reload()} />;
  }
  return (
    <ReportForm
      recipe_id={recipe.id}
      source={source}
      way_back={way_back}
      onReported={setReported}
    />
  );
}

interface ReportFormProps {
  recipe_id: string;
  source: Source;
  way_back: WayBack;
  onReported: (reported: ReportMistakeReply) => void;
}

function ReportForm({ recipe_id, source, way_back, onReported }: ReportFormProps) {
  const { api } = useServices();
  const { allowance, reload: reloadAllowance } = useAllowance();
  // As it was when the screen opened, so that a choice stays what it was.
  const [{ ingredients }] = useState(source.content);
  const [draft, setDraft] = useState(EMPTY_MISTAKE);
  const makeId = useMadeId();
  const { is_sending, problem, send } = useSend();
  const change = (changed: Partial<MistakeDraft>) => setDraft((last) => ({ ...last, ...changed }));

  const report = async () => {
    const mistake = readMistake(draft, ingredients);
    try {
      onReported(await api.reportMistake(recipe_id, { id: makeId(mistake), mistake }));
    } finally {
      // The AI may have been asked all the same.
      await reloadAllowance();
    }
  };

  return (
    <Page title={TITLE} way_back={way_back} wide_width="form">
      <Paragraph>What did the site get wrong when it read “{source.title}”?</Paragraph>
      <ChoiceRow
        label="What is wrong?"
        choices={KINDS}
        value={draft.kind}
        onChoose={(kind) => change({ kind })}
      />
      {draft.kind === 'missed_ingredient' && (
        <TextField
          label="Missing ingredient"
          hint="Its name only, such as eggs."
          value={draft.ingredient_name}
          onChangeText={(ingredient_name) => change({ ingredient_name })}
        />
      )}
      {draft.kind === 'wrong_amount' && (
        <ChoiceRow
          label="Which ingredient?"
          choices={ingredients.map(({ quantity_text, name }, index) => ({
            value: String(index),
            label: `${name}: ${quantity_text || 'no amount'}`,
          }))}
          value={draft.index === undefined ? undefined : String(draft.index)}
          onChoose={(index) => change({ index: Number(index) })}
        />
      )}
      {draft.kind && (
        <TextField
          label={draft.kind === 'wrong_amount' ? 'Right amount' : 'Its amount'}
          hint={
            draft.kind === 'wrong_amount'
              ? 'As the original gives it, such as 2 cups.'
              : 'As the original gives it. Leave it empty if it gives none.'
          }
          value={draft.quantity_text}
          onChangeText={(quantity_text) => change({ quantity_text })}
        />
      )}
      <Quiet>
        Your own recipe is corrected at once. Google’s Gemini AI then reads the original again. The
        shared recipe and its public page are corrected if the AI agrees, or if somebody else
        reports the same mistake. The page can then show the words you type here, without your name.
      </Quiet>
      <Quiet>If the AI does not find the mistake, this uses one import from your allowance.</Quiet>
      <AllowanceLine allowance={allowance} />
      <Status
        words={is_sending ? 'Reading the original again. This can take a minute.' : undefined}
      />
      <Problem words={problem} />
      <Actions>
        <Button label="Send report" is_disabled={is_sending} onPress={() => void send(report)} />
      </Actions>
    </Page>
  );
}
