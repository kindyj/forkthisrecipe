import type { RecreationSummary } from '@forkthisrecipe/shared';
import { useCallback } from 'react';

import { useAllowance } from '@/allowance';
import { useServices } from '@/services';
import {
  Card,
  LoadingPage,
  LoadProblem,
  MoreButton,
  Page,
  Paragraph,
  Quiet,
  showDay,
  TextLink,
  usePages,
} from '@/ui';
import { ListedRemoval } from './admin-removal';

const PAGE = {
  title: 'Recreations',
  way_back: { href: '/settings', label: 'Back to settings' },
  wide_width: 'form',
} as const;

/** For an admin: every recreation on the site. The server checks again who asks. */
export function RecreationListScreen() {
  const { allowance, problem, reload } = useAllowance();
  if (!allowance) {
    return <LoadingPage {...PAGE} problem={problem} onRetry={() => void reload()} />;
  }
  return (
    <Page {...PAGE}>
      {allowance.tier === 'admin' ? (
        <RecreationList />
      ) : (
        <Paragraph>Only an admin can see this list.</Paragraph>
      )}
    </Page>
  );
}

function RecreationList() {
  const { api } = useServices();
  const readPage = useCallback(
    async (cursor?: string) => {
      const { recreations, next_cursor } = await api.listRecreations(cursor);
      return { items: recreations, next_cursor };
    },
    [api],
  );
  const { items: recreations, problem, reload, ...more } = usePages(readPage);
  return (
    <>
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {!recreations && !problem && <Paragraph>One moment…</Paragraph>}
      {recreations?.length === 0 && <Paragraph>There are none yet.</Paragraph>}
      {recreations?.map((recreation) => (
        <RecreationCard key={recreation.recreation_id} recreation={recreation} onRemoved={reload} />
      ))}
      <MoreButton {...more} />
    </>
  );
}

interface RecreationCardProps {
  recreation: RecreationSummary;
  onRemoved: () => Promise<void>;
}

function RecreationCard({ recreation, onRemoved }: RecreationCardProps) {
  const { device } = useServices();
  const { recreation_id, dish_name, maker_name, created_at_ms } = recreation;
  return (
    <Card>
      <TextLink href={`/recreations/${recreation_id}`}>{dish_name}</TextLink>
      <Paragraph>{maker_name === null ? 'Nobody’s own dish' : `by ${maker_name}`}</Paragraph>
      <Quiet>{showDay(created_at_ms, device.utcOffsetMinsAt(created_at_ms))}</Quiet>
      <ListedRemoval
        recreation_id={recreation_id}
        spoken_name={maker_name === null ? dish_name : `${dish_name} by ${maker_name}`}
        onRemoved={onRemoved}
      />
    </Card>
  );
}
