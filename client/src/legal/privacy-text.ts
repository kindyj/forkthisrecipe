import {
  ACCOUNT_DELETION,
  AVAILABILITY_NOTICE,
  CONTACT_EMAIL,
  COVERAGE,
  GOOGLE_PRIVACY_URL,
  HOUSEHOLD_CHANGES,
  MINIMUM_AGE,
  NOTICE_OF_CHANGES,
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
        'What we keep: your email address, a scrambled password or your Google account number, who is in your household, and the recipes, versions and cooking notes your household saves.',
        'Who can see it: the people in your household. A recipe that comes from a link also gets a public page, without your name and without anything you changed. The one person who runs Fork This Recipe can technically read it too, and so can the companies that carry it for us (see below).',
        'Do we sell it? No. There are no ads and no tracking.',
        'How to delete it: go to Settings and choose “Delete my account”, or write to us. If someone else is in your household, what is saved there stays with them.',
        `Who we are: Joshua Kindy, one person, not a company. Write to ${CONTACT_EMAIL}.`,
      ],
    },
    {
      heading: 'Who runs Fork This Recipe',
      paragraphs: [
        OPERATOR,
        `Fork This Recipe is a free recipe box for a household. This policy covers ${COVERAGE}. It says what is stored, who handles it and how to delete it.`,
      ],
    },
    {
      heading: 'What is stored',
      paragraphs: ['We store what you give us so that the service can work:'],
      bullets: [
        'Your email address.',
        'Your password, if you have one, scrambled one way, so that we cannot read it.',
        'If you sign in with Google: the number Google uses to identify your Google account.',
        'Your household: which members are in it, when it was created and when each member joined.',
        'The email address of each person you invite, and that you invited them.',
        'The recipes your household saves, with every version of each, when it was made, how, and which member made it.',
        'Each cooking you log: the date and time, how far your device’s clock was from UTC, the version you cooked, your verdict, what you changed, what you want to try next time and whether that is still open, and which member logged it.',
        'For a recipe from a link: the link, the original’s title, its creator’s name and page where we find them, the recipe as rewritten by AI, when we read the original, and which member brought it in first.',
        'A record of each time you use the AI: what kind of use it was, when, which allowance and AI model it was, and how much text went in and came out, counted in tokens. It does not hold the text itself.',
        'If we make you a beta tester: your email address and when we added it. We may add your address before you sign up. Ask us and we will take it off.',
        'If you ask for a page to be removed: your reason, your email address if you give one, and when you asked. You do not need an account for that.',
        'A scrambled code that keeps you signed in, and scrambled codes for confirmation, password-reset and invitation links.',
      ],
      closing: [
        'Text you paste to have a recipe read from it is not stored by us, but Google keeps it for up to 55 days (see “Recipes read by AI”). The recipe that comes out of it is stored.',
        'If you start signing up but do not confirm, or someone invites you, we hold your email address (and, for a sign-up, the scrambled password) until the link expires and is cleared.',
      ],
    },
    {
      heading: 'Recipes read by AI',
      paragraphs: [
        'We use an AI provider, Google Gemini, for the three things below.',
        'We use Google’s paid service. Google does not use what we send to improve its products. It keeps what is sent and what comes back for up to 55 days to detect abuse, and its staff may look at something that is flagged. It may be held outside the United States.',
        'We do not add your name or email address, but anything you write in the text or the note is sent.',
      ],
      bullets: [
        'When you add a recipe from a link, Gemini is sent the link of a video, or the text of the web page the link leads to. Our server reads that page itself, so the page’s owner sees a visit from us and not from you. If somebody has already brought in the same link, nothing is sent.',
        'When you paste text, Gemini is sent that text.',
        'When you log a cooking and say what you changed, Gemini is sent your change note and the recipe it changes, as part of saving it, to write the new version. What you want to try next time and your verdict are not sent.',
      ],
      closing: [
        'Do not submit a link or text that you want to keep private, and leave private things out of what you changed. A recipe you type in by hand is not sent, unless you later describe a change to it.',
      ],
    },
    {
      heading: 'Public recipe pages',
      paragraphs: [
        'A recipe that comes from a link gets a page that anybody can open. It shows the recipe as rewritten by AI, the original’s title, its creator’s name where we found it, and a link to the original. It does not show who brought it in, your versions, your cookings or your notes. A recipe you type or paste gets no public page.',
        'The original’s own link is on the page, so do not bring in an unlisted video or a link that contains a private code. When we read the original can be seen too: our server gives the time to anybody who asks it for the page.',
        'The page stays when you remove the recipe from your box or delete your account.',
        `Anybody can ask for a page to be removed, with the button on it. It is then hidden at once, and we keep a hidden copy so that the same link cannot be brought in again. Write to ${CONTACT_EMAIL} to have that copy deleted; the link can then be brought in again. Households that saved the recipe keep their copy and its credit.`,
        `We use YouTube API Services; Google’s privacy policy is at ${GOOGLE_PRIVACY_URL}.`,
        'On the website a recipe from YouTube can play its video. Nothing is loaded from YouTube until you press the button to play it. After that YouTube, which is Google, sees your IP address and which video you play, and Google’s privacy policy applies. Following a link to an original or its creator takes you to a site we do not run.',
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
        'Everyone in your household sees everything saved there, each other’s email addresses and when each person joined. If you invite someone, the invitation shows them your email address. Anyone in the household can invite someone else. If you leave or are removed, you can no longer see what the household saved, and what you added stays there. Other households cannot see any of it.',
        HOUSEHOLD_CHANGES,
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
        'If you press “Save to my recipe box” on a public page before you sign in: which recipe it was, until you have signed in and are taken back to it.',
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
        'We set no cookies of our own, and none for advertising or tracking. Our host, Microsoft Azure, and Cloudflare may set cookies that are needed to deliver the site: Azure’s keep your requests on the same server, and Cloudflare’s tell people from bots. Cloudflare’s network may also receive your browser’s reports of failed connections to the site.',
        'If you play a YouTube video, YouTube’s player may keep things of its own in your browser.',
        'We show no ads and put no advertising or analytics trackers in the app. We do not sell your information. We use it only to run, protect and repair the service. We do not add other companies’ tracking or advertising code.',
        'We do not track you across other sites, so we do nothing different when a browser sends a Do Not Track signal.',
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
        'Resend sends our email using Amazon Web Services. It receives the address and the message (see “How long we keep things”).',
        'Google Gemini reads recipes and rewrites them (see “Recipes read by AI”). When you bring in a YouTube link, our server also asks YouTube for the video’s title and creator.',
        'If you email us, your message is handled by Google, which provides our mailbox.',
        'If you sign in with Google, Google tells us your email address and the number that identifies your Google account (see “Signing in with Google”).',
      ],
      closing: [
        'Microsoft Azure and Cloudflare also see your IP address and what kind of browser or device you use, and may keep logs of it. Our server also uses your IP address to limit repeated attempts to sign in, sign up, reset a password, send invitations, use the AI, open public recipe pages or ask for one to be removed. For that it is held in memory only and counts for 15 minutes or an hour, depending on what is limited; it is then cleared as later attempts, by anybody, are counted.',
      ],
    },
    {
      heading: 'If you are outside the United States',
      paragraphs: [
        'Fork This Recipe is run from the United States and your information is stored there. Privacy law there may protect you less than the law where you live.',
      ],
    },
    {
      heading: 'If you are in the EEA, the UK or Switzerland',
      paragraphs: [
        'We use your information to provide the service you ask for (our contract with you), and to keep it safe, count what it costs and credit creators (our legitimate interests). It is stored in the United States.',
        `You have the right to a copy of your information, to have it corrected or deleted, to a portable copy, to limit how it is used, and to object to its use. Write to ${CONTACT_EMAIL} and we will answer within one month. You can also complain to your data protection authority.`,
      ],
    },
    {
      heading: 'How long we keep things',
      paragraphs: [],
      bullets: [
        'A sign-up link works for 24 hours, a password-reset link for 1 hour, an invitation for 7 days and a sign-in for 180 days. What we hold for one that has expired is cleared when the next of the same kind is made, by anybody.',
        'Your account is kept until you delete it, and what your household saves until a member deletes it or the household is deleted.',
        'The records of AI use, the public recipe pages and the requests to remove one are kept until we delete them. So is the list of beta testers, except that deleting your account takes you off it.',
        'Google Gemini keeps what it is sent and what it answers for up to 55 days.',
        'Resend, which sends our email, keeps a copy of each message for a limited time (30 days when this was written).',
        'Our host makes automatic backups of everything we store, and each is kept for 30 days.',
      ],
    },
    {
      heading: 'Deleting your account',
      paragraphs: [
        ACCOUNT_DELETION,
        'Deleting your account removes your email address, scrambled password, Google account number and sign-ins. If other members remain, the household and everything saved in it, including what you added, stay with them. If you were the only member, the household and everything saved in it are deleted. The same happens if you are the only member and you accept an invitation to join another household; the app asks you to confirm first.',
        'What stays with a household no longer says it was yours. The record of each time you used the AI stays too, without its link to you, so that we can count what the service costs. If you were a beta tester, your address is taken off that list.',
        'A public recipe page, and a request to remove one, are not part of your account and stay. To have your email address taken out of a removal request, write to us.',
        'Deleted information can remain in the host’s backups for up to 30 days, and is then gone.',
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
        `When this policy changes, the new version is posted on this page with a new date. ${NOTICE_OF_CHANGES}`,
      ],
    },
    {
      heading: 'Contact',
      paragraphs: [`Questions or requests about your information go to ${CONTACT_EMAIL}.`],
    },
  ],
};
