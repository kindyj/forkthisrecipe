import { AllowanceSection } from '@/allowance';
import { DeleteAccount, SignOutButton } from '@/auth';
import { HouseholdSection } from '@/households';
import { LegalLinks } from '@/legal';
import { Heading, Page, ThemeChoice } from '@/ui';

export function SettingsScreen() {
  return (
    <Page title="Settings" has_home_link>
      <ThemeChoice />
      <HouseholdSection />
      <AllowanceSection />
      <Heading>Account</Heading>
      <SignOutButton />
      <DeleteAccount />
      <LegalLinks />
    </Page>
  );
}
