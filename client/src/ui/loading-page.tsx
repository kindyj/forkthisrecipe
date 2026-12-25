import type { Href } from 'expo-router';

import { LoadProblem } from './load-problem';
import { Page, Paragraph } from './page';

interface LoadingPageProps {
  title: string;
  way_back?: { href: Href; label: string };
  problem: string | undefined;
  onRetry: () => void;
}

/** What a screen shows until it has something to show, or why it has nothing. */
export function LoadingPage({ title, way_back, problem, onRetry }: LoadingPageProps) {
  return (
    <Page title={title} way_back={way_back}>
      {problem ? (
        <LoadProblem words={problem} onRetry={onRetry} />
      ) : (
        <Paragraph>One moment…</Paragraph>
      )}
    </Page>
  );
}
