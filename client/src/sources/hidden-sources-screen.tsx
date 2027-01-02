import type { HiddenSource } from '@forkthisrecipe/shared';
import { useCallback, useState } from 'react';

import { useAllowance } from '@/allowance';
import { useServices } from '@/services';
import {
  Card,
  ConfirmedAction,
  LoadingPage,
  LoadProblem,
  MoreButton,
  OutsideLink,
  Page,
  Paragraph,
  Quiet,
  showDay,
  usePages,
} from '@/ui';

const PAGE = {
  title: 'Hidden pages',
  way_back: { href: '/settings', label: 'Back to settings' },
  wide_width: 'form',
} as const;

/** For an admin: every source that is hidden, and the way to restore one. The server checks again who asks. */
export function HiddenSourcesScreen() {
  const { allowance, problem, reload } = useAllowance();
  if (!allowance) {
    return <LoadingPage {...PAGE} problem={problem} onRetry={() => void reload()} />;
  }
  return (
    <Page {...PAGE}>
      {allowance.tier === 'admin' ? (
        <HiddenSourceList />
      ) : (
        <Paragraph>Only an admin can see this list.</Paragraph>
      )}
    </Page>
  );
}

function HiddenSourceList() {
  const { api } = useServices();
  const readPage = useCallback(
    async (cursor?: string) => {
      const { hidden_sources, next_cursor } = await api.listHiddenSources(cursor);
      return { items: hidden_sources, next_cursor };
    },
    [api],
  );
  const { items: sources, problem, reload, ...more } = usePages(readPage);
  // A restore takes its row away even when the list cannot be read again. A page hidden again since
  // then has a newer request, so its count differs and it shows.
  const [restored, setRestored] = useState<ReadonlyMap<string, number>>(new Map());
  const still_hidden = sources?.filter(
    (source) => restored.get(source.source_id) !== source.removal_request_count,
  );
  const onRestored = async ({ source_id, removal_request_count }: HiddenSource) => {
    setRestored((last) => new Map(last).set(source_id, removal_request_count));
    await reload();
  };
  return (
    <>
      {problem && <LoadProblem words={problem} onRetry={() => void reload()} />}
      {!sources && !problem && <Paragraph>One moment…</Paragraph>}
      {sources?.length === 0 && <Paragraph>No page is hidden.</Paragraph>}
      {still_hidden?.map((source) => (
        <HiddenSourceCard key={source.source_id} source={source} onRestored={onRestored} />
      ))}
      <MoreButton {...more} />
    </>
  );
}

interface HiddenSourceCardProps {
  source: HiddenSource;
  onRestored: (source: HiddenSource) => Promise<void>;
}

function HiddenSourceCard({ source, onRestored }: HiddenSourceCardProps) {
  const { api, device } = useServices();
  const { source_id, url, title, creator_name, removal_requests, removal_request_count } = source;
  const shown_count = removal_requests.length;
  return (
    <Card>
      <OutsideLink address={url}>{title}</OutsideLink>
      <Paragraph>{`by ${creator_name ?? 'whoever made the original'}`}</Paragraph>
      <Quiet>{url}</Quiet>
      {shown_count === 0 && <Paragraph>No removal request is kept for it.</Paragraph>}
      {removal_requests.map(({ reason, requested_at_ms }, place) => (
        <Paragraph key={place}>
          {`Asked on ${showDay(requested_at_ms, device.utcOffsetMinsAt(requested_at_ms))}: ${reason}`}
        </Paragraph>
      ))}
      {removal_request_count > shown_count && (
        <Quiet>{`These are the newest ${shown_count} of ${removal_request_count} requests.`}</Quiet>
      )}
      <ConfirmedAction
        ask_label="Restore this page"
        spoken_label={`Restore this page: ${title}`}
        warning="Everybody can open its page again, and its link can be imported again. The removal requests are kept."
        confirm_label="Make it public again"
        spoken_confirm_label={`Make it public again: ${title}`}
        keep_label="Keep it hidden"
        onConfirm={async () => {
          await api.restoreSource(source_id);
          await onRestored(source);
        }}
      />
    </Card>
  );
}
