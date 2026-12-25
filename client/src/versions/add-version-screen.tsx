import type { Recipe, RecipeContent } from '@forkthisrecipe/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { draftOf, RecipeForm, useRecipe } from '@/recipe-content';
import { useServices } from '@/services';
import { LoadingPage, Paragraph, ShownError, TextField, useIsOpen, useMadeId } from '@/ui';

const TITLE = 'Make your own version';
const SUMMARY_MAX_LENGTH = 300;

/** Writes a new version by hand, starting from what the current one says. */
export function AddVersionScreen() {
  const { recipe_id, recipe, problem, reload } = useRecipe();
  if (recipe) return <AddVersion recipe={recipe} />;
  return (
    <LoadingPage
      title={TITLE}
      way_back={{ href: `/recipes/${recipe_id}`, label: 'Back to the recipe' }}
      wide_width="form"
      problem={problem}
      onRetry={() => void reload()}
    />
  );
}

function AddVersion({ recipe }: { recipe: Recipe }) {
  const { api } = useServices();
  const router = useRouter();
  const makeId = useMadeId();
  const isOpen = useIsOpen();
  // From the version that was current as the screen opened: a later read changes nothing typed.
  const [made_from] = useState(recipe.current_version);
  const [draft, setDraft] = useState(() => draftOf(made_from.content));
  const [change_summary, setChangeSummary] = useState('');
  const recipe_href = `/recipes/${recipe.id}` as const;

  async function save(content: RecipeContent) {
    const words = change_summary.trim();
    if (!words) throw new ShownError('Say in a few words what is different.');
    if (words.length > SUMMARY_MAX_LENGTH) {
      throw new ShownError('What is different is too long. It can have 300 characters.');
    }
    const adding = { content, change_summary: words, made_from_version_id: made_from.id };
    await api.addVersion(recipe.id, { ...adding, id: makeId(adding) });
    if (isOpen()) router.dismissTo(recipe_href);
  }

  return (
    <RecipeForm
      title={TITLE}
      way_back={{ href: recipe_href, label: 'Back to the recipe' }}
      intro={
        <Paragraph>
          Change what you like. The version you have now is kept, and you can go back to it.
        </Paragraph>
      }
      draft={draft}
      onChange={setDraft}
      submit_label="Save as our version"
      onSubmit={save}
    >
      <TextField
        label="What is different?"
        hint="One line, such as less sugar and more lemon."
        value={change_summary}
        onChangeText={setChangeSummary}
      />
    </RecipeForm>
  );
}
