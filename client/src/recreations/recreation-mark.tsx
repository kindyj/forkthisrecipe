import type { NamedDish } from '@forkthisrecipe/shared';

import { Paragraph } from '@/ui';

/** Says that the AI wrote the recipe, and what it had in mind. It stands wherever the recipe does. */
export function RecreationMark({ dish_name, maker_name }: NamedDish) {
  return (
    <Paragraph>
      {maker_name === null
        ? `Written by AI, modelled on this dish: ${dish_name}.`
        : `Written by AI, modelled on the ${dish_name} by ${maker_name}. It is not the maker’s own recipe.`}
    </Paragraph>
  );
}
