import type { Credit } from '@forkthisrecipe/shared';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { useServices } from '@/services';
import { Button, useIsWide } from '@/ui';

/** The id in the address the server gives a video, or nothing for any other address. */
export function readVideoId(address: string): string | undefined {
  return /^https:\/\/www\.youtube\.com\/watch\?v=([\w-]{11})$/.exec(address)?.[1];
}

/**
 * The video, on the website only. YouTube is asked for nothing until the press: until then it is
 * not told who looks at which recipe.
 */
export function YoutubePlayer({ source }: { source: Pick<Credit, 'kind' | 'url'> }) {
  const { browser } = useServices();
  const is_wide = useIsWide();
  const [is_open, setIsOpen] = useState(false);
  const video_id = source.kind === 'youtube' ? readVideoId(source.url) : undefined;
  if (!browser || !video_id) return null;
  if (!is_open) {
    return <Button label="Play the video here" tone="plain" onPress={() => setIsOpen(true)} />;
  }
  return (
    <View style={[styles.frame, is_wide && styles.slim]}>
      <iframe
        title="The video this recipe came from"
        src={`https://www.youtube-nocookie.com/embed/${video_id}`}
        // YouTube refuses to play for a page that does not say where it is.
        referrerPolicy="strict-origin-when-cross-origin"
        allow="encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        style={{ width: '100%', height: '100%', border: 0 }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { width: '100%', aspectRatio: 16 / 9, borderRadius: 14, overflow: 'hidden' },
  // YouTube wants a player at least 200 pixels tall, which the slim column's width does not give.
  slim: { minHeight: 200 },
});
