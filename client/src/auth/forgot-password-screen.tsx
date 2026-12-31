import { useRouter } from 'expo-router';

import { SignInLink } from '@/navigation';
import { useServices } from '@/services';
import { Form, Page, Paragraph } from '@/ui';

export function ForgotPasswordScreen() {
  const { api } = useServices();
  const router = useRouter();
  return (
    <Page title="Forgot your password?">
      <Paragraph>We will send you a link to choose a new one.</Paragraph>
      <Form
        fields={[{ name: 'email', label: 'Email address', kind: 'email' }]}
        submit_label="Send the link"
        onSubmit={async ({ email }) => {
          await api.requestPasswordReset(email);
          router.push('/check-your-email');
        }}
      />
      <SignInLink>Sign in</SignInLink>
    </Page>
  );
}
