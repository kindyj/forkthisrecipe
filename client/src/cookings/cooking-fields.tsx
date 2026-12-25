import type { ReactNode } from 'react';

import { Beside, ChoiceRow, Part, TextField } from '@/ui';
import type { CookingDraft } from './cooking-draft';
import { VERDICT_CHOICES } from './verdicts';

interface CookingFieldsProps {
  draft: CookingDraft;
  onChange: (draft: CookingDraft) => void;
  /** What stands below the change note. */
  children: ReactNode;
}

export function CookingFields({ draft, onChange, children }: CookingFieldsProps) {
  return (
    <>
      <Beside>
        <Part>
          <ChoiceRow
            label="How was it?"
            choices={VERDICT_CHOICES}
            value={draft.verdict}
            onChoose={(verdict) => onChange({ ...draft, verdict })}
          />
        </Part>
        <Part>
          <TextField
            label="When"
            hint="Year, month and day."
            value={draft.day_text}
            onChangeText={(day_text) => onChange({ ...draft, day_text })}
          />
        </Part>
      </Beside>
      <Beside>
        <Part>
          <TextField
            label="What did you change?"
            hint="If anything. Up to 2,000 characters."
            multiline
            value={draft.change_note}
            onChangeText={(change_note) => onChange({ ...draft, change_note })}
          />
          {children}
        </Part>
        <Part>
          {' '}
          <TextField
            label="What will you try next time?"
            hint="If anything. Up to 2,000 characters."
            multiline
            value={draft.next_time_note}
            onChangeText={(next_time_note) => onChange({ ...draft, next_time_note })}
          />
        </Part>
      </Beside>
    </>
  );
}
