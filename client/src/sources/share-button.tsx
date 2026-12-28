import { useState } from 'react';
import { Share } from 'react-native';

import { useServices } from '@/services';
import { Button, Status } from '@/ui';

/** Gives the address of the public page away: copied on the website, shared in the iPhone app. */
export function ShareButton({ page_path }: { page_path: `/${string}` }) {
  const { browser, site_url } = useServices();
  const [words, setWords] = useState<string>();
  const address = `${site_url}${page_path}`;

  async function share() {
    try {
      if (!browser) {
        await Share.share({ url: address });
        return;
      }
      await browser.copyText(address);
      setWords(`Copied ${address}. It shows the original recipe, not your changes.`);
    } catch {
      setWords(`Copy this address to share it: ${address}`);
    }
  }

  return (
    <>
      <Button label="Share" tone="plain" onPress={() => void share()} />
      <Status words={words} />
    </>
  );
}
