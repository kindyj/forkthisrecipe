import {
  ACCOUNT_DELETION,
  AVAILABILITY_NOTICE,
  CONTACT_EMAIL,
  COVERAGE,
  MINIMUM_AGE,
  OPERATOR,
  SERVICE_END,
  WAYS_TO_SIGN_IN,
  type LegalDocument,
} from './document.ts';

export const PRIVACY_POLICY: LegalDocument = {
  title: 'Privacy policy',
  intro: [AVAILABILITY_NOTICE],
  sections: [
    {
      heading: 'The short version',
      paragraphs: [],
      bullets: [
        'What we keep: your email address, a scrambled password or your Google account number, and who is in your household. Later, also the recipes, cooking notes and photos your household saves.',
        'Who can see it: the people in your household. The one person who runs Fork This Recipe can technically read it too, and so can the companies that carry it for us (see below).',
        'Do we sell it? No. There are no ads and no tracking.',
        'How to delete it: go to Settings and choose “Delete my account”, or write to us. If someone else is in your household, what is saved there stays with them.',
        `Who we are: Joshua Kindy, one person, not a company. Write to ${CONTACT_EMAIL}.`,
      ],
    },
    {
      heading: 'Who runs Fork This Recipe',
      paragraphs: [
        OPERATOR,
        `Fork This Recipe is a free recipe box for a household. Saving recipes is not built yet: today you can make an account and share a household. This policy covers ${COVERAGE}. It says what is stored, who handles it and how to delete it.`,
      ],
    },
    {
      heading: 'What is stored',
      paragraphs: ['We store what you give us so that the service can work:'],
      bullets: [
        'Your email address.',
        'Your password, if you have one, scrambled so that nobody, including us, can read it back.',
        'If you sign in with Google: the number Google uses to identify your Google account.',
        'Your household: which members are in it, when it was created and when each member joined.',
        'The email address of each person you invite, and that you invited them.',
        'A scrambled code that keeps you signed in, and scrambled codes for confirmation, password-reset and invitation links.',
      ],
      closing: [
        'Later, when the app can save them: the recipes, cooking notes and photos your household adds.',
        'If you start signing up but do not confirm, or someone invites you, we hold your email address (and, for a sign-up, the scrambled password) until the link expires and is cleared.',
      ],
    },
    {
      heading: 'Recipes read by AI',
      paragraphs: [
        'This is not built yet. When the app can turn a link or text into a recipe, what you submit for that may be sent to an AI provider, Google Gemini, to extract the recipe. Google then handles it under its own terms.',
        'Do not submit a link or text that you want to keep private.',
      ],
    },
    {
      heading: 'Signing in with Google',
      paragraphs: [
        WAYS_TO_SIGN_IN,
        'If you choose Google, your browser goes to Google’s own page, where Google’s privacy policy and cookies apply. Google learns that you are signing in to Fork This Recipe, even if you do not finish. Signing in does not send Google anything you save here.',
        'We ask Google only for your email address and the number that identifies your Google account, and we store both. We do not ask for your name, your photo, your contacts or anything else in your Google account.',
        'Google also tells us whether it has verified that address and whether it belongs to a work or school account. We use that to sign you in and do not keep it.',
        'If you already have an account with a password and sign in with a Google account at the same address, the two are joined: your old password stops working, every device that was signed in is signed out, and we email you to say so. You can set a new password with “Forgot your password?”; doing that removes the Google link until you next sign in with Google, which ends that password again.',
        'We join accounts this way only for Gmail addresses and for Google work or school addresses. If your account has a password and any other kind of address, you cannot open it with Google: sign in with your password.',
      ],
    },
    {
      heading: 'People you invite',
      paragraphs: [
        'Everyone in your household sees everything saved there, each other’s email addresses and when each person joined. If you invite someone, the invitation shows them your email address. Anyone in the household can invite someone else. The person who has been in the household longest can remove the others. If you leave or are removed, you can no longer see what the household saved, and what you added stays there. Other households cannot see any of it.',
        'Only invite people who should see what your household saves.',
      ],
    },
    {
      heading: 'On your device',
      paragraphs: ['The app keeps these on your device:'],
      bullets: [
        'The code that keeps you signed in. If you sign out without a connection, it stays until our server has been told.',
        'The choice you make in the app between dark and light.',
        'The website’s own files (its pages, code and pictures), kept by your browser so the app can open when the connection is poor. They hold nothing you saved.',
        'While you sign in with Google: three random codes, kept in that browser tab only. They are removed when Google sends you back to finish signing in, or when you close the tab.',
      ],
      closing: [
        'The website keeps them in your browser’s storage; that is not a cookie.',
        'The app does not keep what your household saves for use without a connection. Anyone who can use your unlocked device may be able to see it.',
      ],
    },
    {
      heading: 'Cookies, ads and tracking',
      paragraphs: [
        'We do not use cookies.',
        'We show no ads and put no advertising or analytics trackers in the app. We do not sell your information. We use it only to run, protect and repair the service. We do not add other companies’ tracking or advertising code.',
      ],
    },
    {
      heading: 'What the person running it can read',
      paragraphs: [
        'Fork This Recipe is run by one person. He is technically able to read what you save, because it is not locked with a key only you hold. He looks only when it is needed to fix a problem, keep the service safe, answer a request from you, or obey the law.',
      ],
    },
    {
      heading: 'Companies that help run the service',
      paragraphs: ['These companies handle information so that the service can run:'],
      bullets: [
        'Microsoft Azure hosts the server and database in the United States.',
        'Cloudflare sits between your device and our server and protects the site. What you send is encrypted on the way, but Cloudflare can technically read it as it passes through, including what you save and your password as you sign in. Some of its servers are outside the United States.',
        'Resend sends our email using Amazon Web Services. It receives the address and the message and keeps a copy for a limited time (30 days when this was written).',
        'If you email us, your message is handled by Google, which provides our mailbox.',
        'If you sign in with Google, Google tells us your email address and the number that identifies your Google account (see “Signing in with Google”).',
      ],
      closing: [
        'Microsoft Azure and Cloudflare also see your IP address and what kind of browser or device you use, and may keep logs of it. Our server also uses your IP address, held briefly in memory, to limit repeated attempts to sign in, sign up, reset a password or send invitations.',
      ],
    },
    {
      heading: 'If you are outside the United States',
      paragraphs: [
        'Fork This Recipe is run from the United States and your information is stored there. Privacy law there may protect you less than the law where you live.',
      ],
    },
    {
      heading: 'Deleting your account',
      paragraphs: [
        ACCOUNT_DELETION,
        'Deleting your account removes your email address, scrambled password, Google account number and sign-ins. If other members remain, the household and everything saved in it, including what you added, stay with them. If you were the only member, the household and everything saved in it are deleted. The same happens if you are the only member and you accept an invitation to join another household; the app asks you to confirm first.',
        'If we keep backups, deleted information can remain in one until that backup is itself deleted.',
        'Deleting your account does not erase copies other people have made for themselves, such as a screenshot.',
      ],
    },
    {
      heading: 'Copies, corrections and deletion',
      paragraphs: [
        'There is no way to download your information yet.',
        `To ask for a copy of your information, a correction or deletion, write to ${CONTACT_EMAIL}.`,
      ],
    },
    {
      heading: 'If the service ends',
      paragraphs: [SERVICE_END],
    },
    {
      heading: 'Legal demands and security',
      paragraphs: [
        'If a court order or law requires us to hand over information, we have to comply.',
        'If someone gets unauthorised access to your information, we will tell you as the law requires.',
      ],
    },
    {
      heading: 'Children',
      paragraphs: ['Fork This Recipe is not directed at children.', MINIMUM_AGE],
    },
    {
      heading: 'Changes to this policy',
      paragraphs: [
        'When this policy changes, the new version is posted on this page with a new date.',
      ],
    },
    {
      heading: 'Contact',
      paragraphs: [`Questions or requests about your information go to ${CONTACT_EMAIL}.`],
    },
  ],
};
