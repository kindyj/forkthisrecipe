import { LANDING_PICTURE_SIZE, LANDING_WORDS } from '@forkthisrecipe/shared';
import { Image, StyleSheet } from 'react-native';

import { LegalLinks } from '@/legal';
import { useServices } from '@/services';
import { useTheme } from '@/theme';
import { Actions, Card, CardGrid, Heading, LinkButton, Page, Paragraph, Prose, Quiet } from '@/ui';

const { pitch, steps, kroger_heading, kroger, cost_heading, cost, sign_up, sign_in } =
  LANDING_WORDS;

/** What the site is and does, for somebody who has not signed in. */
export function LandingScreen() {
  const theme = useTheme();
  // The iPhone app has no address of its own for the pictures to be found under.
  const { site_url } = useServices();
  return (
    <Page title={pitch} wide_width="full" is_first_page>
      <CardGrid across={3}>
        {steps.map(({ words, picture_path, picture_words }, index) => (
          <Card key={picture_path} is_in_grid>
            <Quiet>{`Step ${index + 1}`}</Quiet>
            <Image
              source={{ uri: `${site_url}${picture_path}` }}
              alt={picture_words}
              aria-label={picture_words}
              style={[styles.picture, { borderColor: theme.line }]}
            />
            <Paragraph>{words}</Paragraph>
          </Card>
        ))}
      </CardGrid>
      <Heading>{kroger_heading}</Heading>
      <Prose>
        <Paragraph>{kroger}</Paragraph>
      </Prose>
      <Heading>{cost_heading}</Heading>
      <Paragraph>{cost}</Paragraph>
      <Actions>
        <LinkButton href="/sign-up" label={sign_up} />
        <LinkButton href="/sign-in" label={sign_in} tone="plain" />
      </Actions>
      <LegalLinks />
    </Page>
  );
}

const styles = StyleSheet.create({
  picture: {
    width: '100%',
    aspectRatio: LANDING_PICTURE_SIZE.width_px / LANDING_PICTURE_SIZE.height_px,
    borderWidth: 1,
    borderRadius: 10,
    marginVertical: 6,
  },
});
