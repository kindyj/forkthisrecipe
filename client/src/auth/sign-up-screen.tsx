import { useRouter } from 'expo-router';

import { Agreement, LegalLinks } from '@/legal';
import { SignInLink } from '@/navigation';
import { useServices } from '@/services';
import { Form, Page } from '@/ui';
import { GoogleButton } from './google-button';

export function SignUpScreen() {
  const { api } = useServices();
  const router = useRouter();
  return (
    <Page title="Create an account">
      <Form
        fields={[
          { name: 'email', label: 'Email address', kind: 'email' },
          { name: 'password', label: 'Password (at least 10 characters)', kind: 'new_password' },
        ]}
        submit_label="Create account"
        onSubmit={async (sign_up) => {
          await api.signUp(sign_up);
          // Replaced, so that the filled-in form is not kept underneath.
          router.replace('/check-your-email');
        }}
      />
      <GoogleButton label="Sign up with Google" />
      <SignInLink>I already have an account</SignInLink>
      <Agreement />
      <LegalLinks />
    </Page>
  );
}
