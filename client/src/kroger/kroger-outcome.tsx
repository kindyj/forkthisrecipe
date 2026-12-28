import type { KrogerTripEnd } from '@forkthisrecipe/shared';

import { LinkButton, OutsideLinkButton, Page, Paragraph } from '@/ui';
import { MODALITY_WORDS } from './at-store';

const LOOK_FIRST = 'Look in your Kroger cart before you try again.';
const NOTHING_ADDED = 'Nothing was added to your Kroger cart';

interface Outcome {
  title: string;
  words: string;
  /** Whether there may be something in the cart to look at. */
  has_cart_link: boolean;
}

/** Says how a trip to Kroger ended as the whole of a page, or that it is over and was said before. */
export function KrogerOutcome({ end }: { end: KrogerTripEnd | 'over' }) {
  const { title, words, has_cart_link } = end === 'over' ? OVER : outcomeOf(end);
  const recipe_id = end === 'over' ? null : end.recipe_id;
  return (
    <Page title={title} is_title_live>
      <Paragraph>{words}</Paragraph>
      {has_cart_link && (
        <OutsideLinkButton
          label="Open my Kroger cart"
          address="https://www.kroger.com/cart"
          site_name="Kroger"
        />
      )}
      <LinkButton
        href={recipe_id === null ? '/' : `/recipes/${recipe_id}`}
        label={recipe_id === null ? 'Recipe box' : 'Back to the recipe'}
        tone={has_cart_link ? 'plain' : 'lamp'}
        is_way_back
      />
    </Page>
  );
}

const OVER: Outcome = {
  title: 'This trip to Kroger is over',
  words: 'Opening this page again adds nothing. Look in your Kroger cart to see what is in it.',
  has_cart_link: true,
};

function outcomeOf({ outcome, items_count, modality }: KrogerTripEnd): Outcome {
  switch (outcome) {
    case 'added': {
      const items = items_count === 1 ? '1 item was' : `${items_count ?? 'The'} items were`;
      const purpose = modality === null ? '' : ` for ${MODALITY_WORDS[modality]}`;
      return {
        title: `${items} added to your Kroger cart${purpose}`,
        words: 'Check the store and the prices there before you order.',
        has_cart_link: true,
      };
    }
    case 'declined':
      return {
        title: NOTHING_ADDED,
        words: 'You did not agree at Kroger.',
        has_cart_link: false,
      };
    case 'sign_in_failed':
      return {
        title: NOTHING_ADDED,
        words: 'Signing in at Kroger did not work. Start again from the recipe.',
        has_cart_link: false,
      };
    case 'not_added':
      return {
        title: NOTHING_ADDED,
        words: 'Kroger refused the items. Try again later.',
        has_cart_link: false,
      };
    case 'expired':
      return {
        title: 'That link from Kroger no longer works',
        words: `It has expired or was used already. ${LOOK_FIRST}`,
        has_cart_link: true,
      };
    case 'unsure':
      return {
        title: 'Kroger did not say whether it added the items',
        words: LOOK_FIRST,
        has_cart_link: true,
      };
  }
}
