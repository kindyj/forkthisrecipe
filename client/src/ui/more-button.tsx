import { Button } from './button';
import { Actions } from './wide';

interface MoreButtonProps {
  has_more: boolean;
  is_reading_more: boolean;
  readMore: () => Promise<void>;
}

/** The way to the next page of a list, while there is one. Give it what `usePages` answers. */
export function MoreButton({ has_more, is_reading_more, readMore }: MoreButtonProps) {
  if (!has_more) return null;
  return (
    <Actions>
      <Button
        label="Show more"
        tone="plain"
        is_disabled={is_reading_more}
        onPress={() => void readMore()}
      />
    </Actions>
  );
}
