import type { Verdict } from '@forkthisrecipe/shared';

export const VERDICT_WORDS: Record<Verdict, string> = {
  make_again: 'Make again',
  fine: 'It was fine',
  never_again: 'Never again',
};

export const VERDICT_CHOICES = [
  { value: 'make_again', label: VERDICT_WORDS.make_again },
  { value: 'fine', label: VERDICT_WORDS.fine },
  { value: 'never_again', label: VERDICT_WORDS.never_again },
] as const;
