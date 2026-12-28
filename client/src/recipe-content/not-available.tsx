import { Page, Paragraph, TextLink } from '@/ui';

/** In place of a public page that is not there, or not any more. */
export function RecipeNotAvailable() {
  return (
    <Page title="This recipe is not available">
      <Paragraph>It may have been taken off the site, or the link may not be complete.</Paragraph>
      <TextLink href="/">Fork This Recipe home</TextLink>
    </Page>
  );
}
