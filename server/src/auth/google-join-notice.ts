import type { Mail } from '../ports/index.ts';

/** Where the privacy and terms pages tell people to write (`client/src/legal/document.ts`). */
const CONTACT_EMAIL = 'contact@forkthisrecipe.com';

/** Tells a member that their account was joined by a Google account, and what that ended. */
export async function sendJoinNotice(mail: Mail, email: string): Promise<void> {
  await mail.send({
    to: email,
    subject: 'Google sign-in was added to your Fork This Recipe account',
    text: `Google sign-in was added to your Fork This Recipe account.

Your old password no longer works, and other devices were signed out. You can set a new password with “Forgot your password?” on the sign-in page.

If this was not you, write to ${CONTACT_EMAIL}.
`,
  });
}
