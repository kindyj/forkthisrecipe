import type { Finding, FindingKind, Version, VersionCheck } from '@forkthisrecipe/shared';

import { AllowanceLine, useAllowance } from '@/allowance';
import { useServices } from '@/services';
import {
  Actions,
  Button,
  Card,
  Heading,
  Paragraph,
  Problem,
  Prose,
  Quiet,
  showDay,
  showTime,
  Status,
  useSend,
} from '@/ui';

const KIND_WORDS: Record<FindingKind, string> = {
  proportion: 'Amounts',
  missing_ingredient: 'Missing ingredient',
  unused_ingredient: 'Unused ingredient',
  timing: 'Time',
  temperature: 'Temperature',
  food_safety: 'Food safety',
  other: 'Something else',
};

interface CheckSectionProps {
  recipe_id: string;
  version: Version;
  /** Reads the version again, now that it has a new check. */
  onChecked: () => Promise<void>;
}

/** What the AI last found in a version, and the button that asks it. Give it the version's id as key. */
export function CheckSection({ recipe_id, version, onChecked }: CheckSectionProps) {
  const { api } = useServices();
  const { allowance, reload: reloadAllowance } = useAllowance();
  const { is_sending, problem, send } = useSend();

  const check = async () => {
    try {
      await api.checkVersion(recipe_id, version.id);
      await onChecked();
    } finally {
      // A check that failed may have been paid for all the same.
      await reloadAllowance();
    }
  };

  return (
    <Prose>
      <Heading>Check by AI</Heading>
      {version.check && <CheckFindings check={version.check} />}
      <Quiet>
        Google’s Gemini AI reads this version, and an earlier one if there is one, to look for
        problems. This uses one import from your allowance.
      </Quiet>
      <AllowanceLine allowance={allowance} />
      <Status words={is_sending ? 'Checking this version. This can take a minute.' : undefined} />
      <Problem words={problem} />
      <Actions>
        <Button
          label={version.check ? 'Check this version again' : 'Check this version'}
          tone="plain"
          is_disabled={is_sending}
          onPress={() => void send(check)}
        />
      </Actions>
    </Prose>
  );
}

function CheckFindings({ check }: { check: VersionCheck }) {
  const { device } = useServices();
  const { summary, findings, checked_at_ms } = check;
  const utc_offset_mins = device.utcOffsetMinsAt(checked_at_ms);
  const day = showDay(checked_at_ms, utc_offset_mins);
  return (
    <>
      {findings.length === 0 && <Paragraph>Nothing found.</Paragraph>}
      <Paragraph>{summary}</Paragraph>
      {findings.map((finding, index) => (
        <Card key={index}>
          <Quiet>{aboutWords(finding)}</Quiet>
          <Paragraph>{finding.text}</Paragraph>
        </Card>
      ))}
      <Quiet>{`Checked ${day} at ${showTime(checked_at_ms, utc_offset_mins)}.`}</Quiet>
      <Quiet>
        These are suggestions from an AI, not advice. It can be wrong or miss a problem.
      </Quiet>
    </>
  );
}

/** What a finding is about, such as "Amounts · step 2 · flour". */
function aboutWords({ kind, step_number, ingredient_name }: Finding): string {
  const step = step_number === null ? null : `step ${step_number}`;
  return [KIND_WORDS[kind], step, ingredient_name].filter((part) => part !== null).join(' · ');
}
