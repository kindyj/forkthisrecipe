import {
  MAX_WHERE_FROM_LENGTH,
  recreateDishRequestSchema,
  type Recipe,
  type RecreatedRecipe,
} from '@forkthisrecipe/shared';
import { useRouter } from 'expo-router';
import { useState } from 'react';

import { EMPTY_DRAFT, RecipeForm } from '@/recipe-content';
import { useServices } from '@/services';
import { ChoiceRow, Page, Quiet, ShownError, TextField, useIsOpen, useMadeId, useSend } from '@/ui';
import { ImportForm } from './import-form';
import { PicturesField } from './pictures-field';
import { useChosenPictures } from './use-chosen-pictures';

const TITLE = 'Add a recipe';
const WAY_BACK = { href: '/', label: 'Recipe box' } as const;

const WAYS = [
  { value: 'link', label: 'Paste a link' },
  { value: 'text', label: 'Paste text' },
  { value: 'pictures', label: 'Use pictures' },
  { value: 'dish', label: 'Name a dish' },
  { value: 'typed', label: 'Type it in' },
] as const;
type Way = (typeof WAYS)[number]['value'];

/** Five ways in. What was typed for one is still there after looking at another. */
export function AddRecipeScreen() {
  const { api, session, web_searches } = useServices();
  const router = useRouter();
  const makeId = useMadeId();
  const isOpen = useIsOpen();
  const [way, setWay] = useState<Way>('link');
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [dish_text, setDishText] = useState('');
  const [where_from, setWhereFrom] = useState('');
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const sending = useSend();
  const { is_sending, forgetProblem } = sending;
  const chosen = useChosenPictures({ onChange: forgetProblem });

  /** What went wrong with the last thing sent is no longer about what is on the screen. */
  const change =
    <Value,>(set: (value: Value) => void) =>
    (value: Value) => {
      forgetProblem();
      set(value);
    };

  /** The form is replaced, so that going back from the recipe leads to the box. */
  const openRecipe = ({ id }: Recipe) => {
    if (isOpen()) router.replace(`/recipes/${id}`);
  };
  /** What was searched for is shown with the recipe, in the session that asked and only now. */
  const openRecreated = async (send: () => Promise<RecreatedRecipe>) => {
    const token = session.getToken();
    const { web_search, ...recipe } = await send();
    if (web_search && session.getToken() === token) web_searches.remember(recipe.id, web_search);
    openRecipe(recipe);
  };
  const choice = (
    <ChoiceRow label="How do you have it?" choices={WAYS} value={way} onChoose={change(setWay)} />
  );

  if (way === 'typed') {
    return (
      <RecipeForm
        title={TITLE}
        way_back={WAY_BACK}
        intro={
          <>
            {choice}
            <Quiet>Typing a recipe in uses none of your imports.</Quiet>
          </>
        }
        draft={draft}
        onChange={setDraft}
        submit_label="Save to our recipe box"
        onSubmit={async (content) =>
          openRecipe(await api.addRecipe({ id: makeId(content), content }))
        }
      />
    );
  }
  return (
    <Page title={TITLE} way_back={WAY_BACK} wide_width="form">
      {way === 'link' ? (
        <ImportForm
          key="link"
          choice={choice}
          sending={sending}
          field={
            <TextField
              label="Link"
              hint="A YouTube video, a Facebook or Instagram reel, or a web page with a recipe."
              autoCapitalize="none"
              autoCorrect={false}
              inputMode="url"
              value={link}
              onChangeText={change(setLink)}
            />
          }
          about="A recipe from a link also gets a public page here, with credit to its creator. What you change stays in your household."
          waiting_words="Reading the recipe. A video can take more than a minute. Keep this page open."
          onSubmit={async () => {
            const url = readTyped(link, 2000, 'Paste a link first.');
            openRecipe(await api.importRecipe({ id: makeId({ url }), url }));
          }}
        />
      ) : way === 'pictures' ? (
        <ImportForm
          key="pictures"
          choice={choice}
          sending={sending}
          field={
            <>
              <PicturesField chosen={chosen} is_sending={is_sending} />
              <TextField
                label="Where it is from (optional)"
                hint="For a written recipe: a book or a person, for example. It is shown with the recipe."
                maxLength={MAX_WHERE_FROM_LENGTH}
                value={where_from}
                editable={!is_sending}
                onChangeText={change(setWhereFrom)}
              />
            </>
          }
          about="The pictures are used to read the recipe and are not kept on our server. A written recipe is for your household only and gets no public page. If they show a dish instead, the AI writes its own recipe for something like it, and that one gets a public page."
          not_ready_words={
            chosen.is_opening
              ? 'You can have the recipe read once the pictures are open.'
              : undefined
          }
          waiting_words="Sending the pictures and reading the recipe. This can take two minutes. Keep this page open."
          onSubmit={async () => {
            const { pictures } = chosen;
            chosen.forgetProblem();
            if (pictures.length === 0) throw new ShownError('Take or choose a picture first.');
            const id = makeId({ picture_ids: pictures.map((picture) => picture.id), where_from });
            const jpegs = pictures.map(({ jpeg_base64 }) => jpeg_base64);
            const sent = { id, pictures: jpegs, where_from, may_recreate_dish: true };
            await openRecreated(() => api.readPictures(sent));
          }}
        />
      ) : way === 'dish' ? (
        <ImportForm
          key="dish"
          choice={choice}
          sending={sending}
          field={
            <TextField
              label="Dish"
              hint="Its name, and who makes it if it is from a restaurant or a brand. If you have the recipe, use “Paste text” instead."
              // A field of one line would join the lines of a recipe pasted here, and hide that it is one.
              multiline
              is_short
              blurOnSubmit
              value={dish_text}
              editable={!is_sending}
              onChangeText={change(setDishText)}
            />
          }
          use_words="Having a recipe written uses one import."
          about="The AI writes its own recipe for something like the dish, and may search the web for it. It gets a public page here, and whoever asks for the same dish is given it too. The page does not say who asked. What you change stays in your household."
          submit_label="Write a recipe"
          waiting_words="Finding out about the dish and writing a recipe. This can take two minutes. Keep this page open."
          onSubmit={async () => {
            const named = readDish(dish_text);
            const sent = { id: makeId({ named }), dish_text: named };
            await openRecreated(() => api.recreateDish(sent));
          }}
        />
      ) : (
        <ImportForm
          key="text"
          choice={choice}
          sending={sending}
          field={
            <TextField
              label="The recipe"
              hint="Copy it from anywhere. It does not have to be tidy."
              multiline
              value={text}
              onChangeText={change(setText)}
            />
          }
          waiting_words="Reading the recipe. This can take a minute. Keep this page open."
          onSubmit={async () => {
            const pasted = readTyped(text, 30_000, 'Paste the recipe first.');
            openRecipe(await api.pasteRecipe({ id: makeId({ pasted }), text: pasted }));
          }}
        />
      )}
    </Page>
  );
}

function readTyped(typed: string, max_length: number, missing_words: string): string {
  const words = typed.trim();
  if (!words) throw new ShownError(missing_words);
  if (words.length > max_length) {
    throw new ShownError(`That is too long. It can have ${max_length} characters.`);
  }
  return words;
}

/** The name of a dish, told apart from a recipe that was pasted in its place. */
function readDish(typed: string): string {
  const { dish_text } = recreateDishRequestSchema.shape;
  const read = dish_text.safeParse(typed);
  if (read.success) return read.data;
  const is_more =
    /\S\s*[\r\n]\s*\S/.test(typed) || read.error.issues.some(({ code }) => code === 'too_big');
  throw new ShownError(
    is_more
      ? 'That is more than a name. If it is the recipe, put it under “Paste text”.'
      : 'Type the name of a dish first.',
  );
}
