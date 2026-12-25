import { Page, Paragraph, TextLink } from '@/ui';

export function HomeScreen() {
  return (
    <Page title="Recipe box">
      <Paragraph>No recipes yet.</Paragraph>
      <TextLink href="/settings">Settings</TextLink>
    </Page>
  );
}
