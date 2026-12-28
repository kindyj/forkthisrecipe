import { MAX_WHERE_FROM_LENGTH, type Recipe } from '@forkthisrecipe/shared';
import { useRouter } from 'expo-router';
import { useState, type ReactNode } from 'react';

import { AllowanceLine, useAllowance } from '@/allowance';
import { EMPTY_DRAFT, RecipeForm } from '@/recipe-content';
import { useServices } from '@/services';
import {
  Actions,
  Button,
  ChoiceRow,
  Page,
  Problem,
  Quiet,
  ShownError,
  Status,
  TextField,
  useIsOpen,
  useMadeId,
  useSend,
} from '@/ui';
import { PicturesField, type ChosenPicture } from './pictures-field';

const TITLE = 'Add a recipe';
const WAY_BACK = { href: '/', label: 'Recipe box' } as const;

const WAYS = [
  { value: 'link', label: 'Paste a link' },
  { value: 'text', label: 'Paste text' },
  { value: 'pictures', label: 'Use pictures' },
  { value: 'typed', label: 'Type it in' },
] as const;
type Way = (typeof WAYS)[number]['value'];

/** Four ways in. What was typed for one is still there after looking at another. */
export function AddRecipeScreen() {
  const { api } = useServices();
  const router = useRouter();
  const makeId = useMadeId();
  const isOpen = useIsOpen();
  const [way, setWay] = useState<Way>('link');
  const [link, setLink] = useState('');
  const [text, setText] = useState('');
  const [pictures, setPictures] = useState<ChosenPicture[]>([]);
  const [where_from, setWhereFrom] = useState('');
  const [draft, setDraft] = useState(EMPTY_DRAFT);

  /** The form is replaced, so that going back from the recipe leads to the box. */
  const openRecipe = ({ id }: Recipe) => {
    if (isOpen()) router.replace(`/recipes/${id}`);
  };
  const choice = (
    <ChoiceRow label="How do you have it?" choices={WAYS} value={way} onChoose={setWay} />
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
          field={
            <TextField
              label="Link"
              hint="A YouTube video, a Facebook or Instagram reel, or a web page with a recipe."
              autoCapitalize="none"
              autoCorrect={false}
              inputMode="url"
              value={link}
              onChangeText={setLink}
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
          field={
            <>
              <PicturesField pictures={pictures} onChange={setPictures} />
              <TextField
                label="Where it is from (optional)"
                hint="A book or a person, for example. It is shown with the recipe."
                maxLength={MAX_WHERE_FROM_LENGTH}
                value={where_from}
                onChangeText={setWhereFrom}
              />
            </>
          }
          about="The pictures are used to read the recipe and are not kept on our server. The recipe is for your household only and gets no public page."
          waiting_words="Sending the pictures and reading the recipe. This can take two minutes. Keep this page open."
          onSubmit={async () => {
            if (pictures.length === 0) throw new ShownError('Take or choose a picture first.');
            const id = makeId({ picture_ids: pictures.map((picture) => picture.id), where_from });
            const jpegs = pictures.map(({ jpeg_base64 }) => jpeg_base64);
            openRecipe(await api.readPictures({ id, pictures: jpegs, where_from }));
          }}
        />
      ) : (
        <ImportForm
          key="text"
          choice={choice}
          field={
            <TextField
              label="The recipe"
              hint="Copy it from anywhere. It does not have to be tidy."
              multiline
              value={text}
              onChangeText={setText}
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

interface ImportFormProps {
  choice: ReactNode;
  field: ReactNode;
  /** What else to know before sending. */
  about?: string;
  waiting_words: string;
  onSubmit: () => Promise<void>;
}

/** One of the ways that have the recipe read, which counts as an import. */
function ImportForm({ choice, field, about, waiting_words, onSubmit }: ImportFormProps) {
  const { allowance, reload } = useAllowance();
  const { is_sending, problem, send } = useSend();

  const submit = () =>
    send(async () => {
      try {
        await onSubmit();
      } catch (error) {
        // One that found no recipe may have counted all the same.
        void reload();
        throw error;
      }
    });
  return (
    <>
      {/* Looking at another way would hide what became of this one. */}
      {!is_sending && choice}
      {field}
      <Quiet>Reading a recipe uses one import.</Quiet>
      <AllowanceLine allowance={allowance} />
      {about && <Quiet>{about}</Quiet>}
      <Quiet>Google’s Gemini AI reads what you submit here.</Quiet>
      <Status words={is_sending ? waiting_words : undefined} />
      <Problem words={problem} />
      <Actions>
        <Button label="Read the recipe" is_disabled={is_sending} onPress={() => void submit()} />
      </Actions>
    </>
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
