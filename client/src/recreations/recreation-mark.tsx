import type { NamedDish } from '@forkthisrecipe/shared';

import { Paragraph } from '@/ui';

/** Says that the AI wrote the recipe, and what it had in mind. It stands wherever the recipe does. */
export function RecreationMark({ dish_name, maker_name }: NamedDish) {
  const without_article = dish_name.replace(/^the\s+/i, '');
  return (
    <Paragraph>
      {maker_name === null
        ? `Written by AI, modelled on this dish: ${dish_name}.`
        : `Written by AI, modelled on the ${without_article} by ${maker_name}. It is not the maker’s own recipe.`}
    </Paragraph>
  );
}
