import { setTimeout as wait } from 'node:timers/promises';

import {
  recipeContentSchema,
  type NamedDish,
  type RecipeContent,
  type VersionFindings,
  type WebSearch,
} from '@forkthisrecipe/shared';

import type {
  AiSpend,
  CheckOutcome,
  DishOutcome,
  Page,
  PageReader,
  PicturesOutcome,
  ReadOutcome,
  RecipeAi,
  RecreationOutcome,
  VideoFacts,
  VideoFactsReader,
  VideoFile,
  VideoFiles,
} from '../ports/index.ts';

export const SPEND: AiSpend = { model_id: 'stand-in-model', input_tokens: 1200, output_tokens: 80 };

export const PANCAKES: RecipeContent = recipeContentSchema.parse({
  title: 'Pancakes',
  ingredients: [
    { quantity_text: '200 g', name: 'flour' },
    { quantity_text: '', name: 'salt' },
  ],
  steps: ['Mix everything.', 'Fry in a hot pan.'],
});

export const FINDINGS: VersionFindings = {
  summary: 'The batter is too dry.',
  findings: [
    {
      kind: 'proportion',
      text: 'There is no liquid for the flour.',
      step_number: 1,
      ingredient_name: 'flour',
    },
  ],
};

export const WEB_SEARCH: WebSearch = {
  suggestions_html: '<div>Suggested searches</div>',
  queries: ['big one ingredients'],
};

type Rewriting = Awaited<ReturnType<RecipeAi['rewrite']>>;

/** An AI for tests: gives the answers it holds, and keeps what it was asked. */
export function standInRecipeAi() {
  const stand_in = {
    asked: [] as {
      kind:
        | 'video'
        | 'video_file'
        | 'text'
        | 'pictures'
        | 'rewrite'
        | 'check'
        | 'dish'
        | 'recreation'
        | 'searching recreation';
      about: string;
    }[],
    /** Gives the next answers. A test replaces it to fail, or to do something meanwhile. */
    read: async (): Promise<ReadOutcome> => ({ kind: 'recipe', content: PANCAKES, spend: SPEND }),
    look: async (): Promise<PicturesOutcome> => ({
      kind: 'recipe',
      content: PANCAKES,
      spend: SPEND,
    }),
    revise: async (content: RecipeContent, change_note: string): Promise<Rewriting> => ({
      kind: 'recipe',
      content: { ...content, notes: `Rewritten: ${change_note}` },
      change_summary: change_note,
      spend: SPEND,
    }),
    inspect: async (
      _content: RecipeContent,
      _earlier: RecipeContent | null,
    ): Promise<CheckOutcome> => ({ check: FINDINGS, spend: SPEND }),
    /** A dish by exactly the name that was typed, which the AI knows without a search. */
    identify: async (dish_text: string): Promise<DishOutcome> => ({
      ...{ kind: 'dish', dish: { dish_name: dish_text, maker_name: null } },
      ...{ is_search_needed: false, spend: SPEND },
    }),
    invent: async (dish: NamedDish, may_search: boolean): Promise<RecreationOutcome> => ({
      ...{ kind: 'recreation', dish, queries_count: may_search ? 1 : 0 },
      content: { ...PANCAKES, title: `Homemade ${dish.dish_name}` },
      ...{ web_search: may_search ? WEB_SEARCH : null, spend: SPEND },
    }),
    readVideo(watch_url: string) {
      stand_in.asked.push({ kind: 'video', about: watch_url });
      return stand_in.read();
    },
    async readVideoFile({ content }: VideoFile) {
      stand_in.asked.push({ kind: 'video_file', about: await new Response(content).text() });
      return stand_in.read();
    },
    readText(text: string) {
      stand_in.asked.push({ kind: 'text', about: text });
      return stand_in.read();
    },
    readPictures(pictures: string[]) {
      stand_in.asked.push({ kind: 'pictures', about: pictures.join(' ') });
      return stand_in.look();
    },
    rewrite(content: RecipeContent, change_note: string) {
      stand_in.asked.push({ kind: 'rewrite', about: change_note });
      return stand_in.revise(content, change_note);
    },
    check(content: RecipeContent, earlier: RecipeContent | null) {
      stand_in.asked.push({ kind: 'check', about: content.title });
      return stand_in.inspect(content, earlier);
    },
    nameDish(dish_text: string) {
      stand_in.asked.push({ kind: 'dish', about: dish_text });
      return stand_in.identify(dish_text);
    },
    recreate(dish: NamedDish, { may_search }: { may_search: boolean }) {
      const kind = may_search ? 'searching recreation' : 'recreation';
      stand_in.asked.push({ kind, about: [dish.maker_name, dish.dish_name].join(' ').trim() });
      return stand_in.invent(dish, may_search);
    },
  };
  return stand_in satisfies RecipeAi;
}

/** Makes the AI slow enough that a second request arrives while it works on the first. */
export function slowDown(recipe_ai: ReturnType<typeof standInRecipeAi>): void {
  const { read, look, revise, inspect, identify, invent } = recipe_ai;
  recipe_ai.read = async () => {
    await wait(250);
    return read();
  };
  recipe_ai.look = async () => {
    await wait(250);
    return look();
  };
  recipe_ai.revise = async (...asked) => {
    await wait(250);
    return revise(...asked);
  };
  recipe_ai.inspect = async (...asked) => {
    await wait(250);
    return inspect(...asked);
  };
  recipe_ai.identify = async (...asked) => {
    await wait(250);
    return identify(...asked);
  };
  recipe_ai.invent = async (...asked) => {
    await wait(250);
    return invent(...asked);
  };
}

/** Pages for tests: every address has the same one. */
export function standInPageReader() {
  const stand_in = {
    page: {
      text: 'Pancakes. 200 g flour. Mix and fry.',
      title: 'The best pancakes',
      author_name: 'Cook Example',
      author_url: 'https://blog.example.com/about',
    } as Omit<Page, 'url'>,
    /** Where an address leads. One that is not here leads to itself. */
    redirects: {} as Record<string, string>,
    async readPage(url: string): Promise<Page> {
      return { ...stand_in.page, url: stand_in.redirects[url] ?? url };
    },
  };
  return stand_in satisfies PageReader;
}

export function standInVideoFacts() {
  const stand_in = {
    async readFacts(_watch_url: string): Promise<VideoFacts> {
      return {
        title: 'Pancakes in five minutes',
        creator_name: 'Video Cook',
        creator_url: 'https://www.youtube.com/@videocook',
      };
    },
  };
  return stand_in satisfies VideoFactsReader;
}

/** Videos for tests: each address has one, whose content is the address. */
export function standInVideoFiles() {
  const stand_in = {
    opened: [] as string[],
    /** How many were let go of. */
    closed_count: 0,
    async open(url: string): Promise<VideoFile> {
      stand_in.opened.push(url);
      return {
        mime_type: 'video/mp4',
        size_bytes: url.length,
        content: new Blob([url]).stream(),
        close: () => (stand_in.closed_count += 1),
      };
    },
  };
  return stand_in satisfies VideoFiles;
}
