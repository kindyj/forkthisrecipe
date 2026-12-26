import type { Credit } from '@forkthisrecipe/shared';

import { Heading, OutsideLink, Paragraph } from '@/ui';
import { isUntitled } from './reel';
import { YoutubePlayer } from './youtube-player';

/** Whose recipe it was and the way to the original, with the video itself where it can play. */
export function SourceCredit({ source }: { source: Credit }) {
  const { kind, url, title, creator_name, creator_url } = source;
  return (
    <>
      <Heading>Where it came from</Heading>
      {/* A reel or post has no title of its own: what is kept is the one the AI gave the recipe. */}
      {!isUntitled(source) && <Paragraph>{title}</Paragraph>}
      {creator_name && (
        <OutsideLink address={creator_url ?? ''}>{`By ${creator_name}`}</OutsideLink>
      )}
      <OutsideLink address={url}>
        {kind === 'youtube' ? 'Watch the original on YouTube' : 'Open the original page'}
      </OutsideLink>
      <YoutubePlayer source={source} />
    </>
  );
}
