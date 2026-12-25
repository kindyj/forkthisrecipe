import type { Href } from 'expo-router';

import { LoadProblem } from './load-problem';
import { Page, Paragraph, type WideWidth } from './page';

interface LoadingPageProps {
  title: string;
  way_back?: { href: Href; label: string };
  wide_width?: WideWidth;
  problem: string | undefined;
  onRetry: () => void;
}

/** What a screen shows until it has something to show, or why it has nothing. */
export function LoadingPage({ problem, onRetry, ...page }: LoadingPageProps) {
  return (
    <Page {...page}>
      {problem ? (
        <LoadProblem words={problem} onRetry={onRetry} />
      ) : (
        <Paragraph>One moment…</Paragraph>
      )}
    </Page>
  );
}
