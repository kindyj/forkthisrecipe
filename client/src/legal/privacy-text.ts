import {
  COVERAGE,
  GOOGLE_PRIVACY_URL,
  LATEST_VERSION,
  OPERATOR,
  type LegalDocument,
} from './document.ts';

export const PRIVACY_POLICY: LegalDocument = {
  title: 'Privacy policy',
  intro: [`${OPERATOR} This policy covers ${COVERAGE}.`],
  sections: [
    {
      heading: 'What we collect',
      paragraphs: [],
      bullets: [
        'Account details: your email address, your password and, if you sign in with Google, your Google account number and whether Google says the address is verified and belongs to a workspace.',
        'Household details: who is in your household, since when, and who is invited and by whom.',
        'What you enter, upload, link to, choose or report, and what AI makes from it.',
        'Records of use: what was done, when and by whom, and how much AI it used.',
        'Technical details: your IP address, your clock’s difference from UTC and your kind of browser or device.',
        'About other people: the name and page of whoever made a recipe you link to or a dish you name, and the email addresses of people invited, chosen as beta testers or asking for a page to be removed.',
      ],
      closing: [
        'This comes from you, somebody who gives us your address, your device, Google if you sign in with it, the pages that links lead to, and what Google’s AI finds on the web.',
        'We use it to run the service, keep it safe, count its costs, choose beta testers, publish recipes, credit their makers and handle removal requests.',
      ],
    },
    {
      heading: 'Who receives it',
      paragraphs: [],
      bullets: [
        'Your household: everything saved in it, and its members’ email addresses. Somebody you invite: your email address.',
        'Everybody: a recipe from a link, and one AI writes for a dish, gets a public page with the recipe, corrections reported to it, its maker and any link.',
        'Google: what you give the AI features, and the recipes and notes they work on, which its Gemini AI reads and may search the web with; that you are signing in here, if you sign in with Google; and what you email us.',
        `YouTube: we use YouTube API Services. If you play a video, YouTube serves it and any ads in it, receives your IP address, may store or read information on your device, and may collect information about you over time and across sites. Google’s privacy policy is at ${GOOGLE_PRIVACY_URL}.`,
        'Sites that links lead to, such as YouTube, Facebook and Instagram: the link.',
        'Shops whose page you open here, such as Kroger: the ingredient names, the ZIP code you enter, and the store, products and pickup or delivery you choose. Product pictures load from the shop, which receives your IP address and kind of browser or device and may set cookies.',
        'Companies that run the service for us: Microsoft Azure (hosting), Cloudflare (network and email forwarding) and Resend, with Amazon Web Services (sending email). Between them they handle everything you send us, and everything we store or send.',
      ],
      closing: ['We may disclose information when the law requires it.'],
    },
    {
      heading: 'On your device',
      paragraphs: [
        'We store what the service needs to work: your sign-in, your choices and the website’s own files. Microsoft Azure and Cloudflare may set cookies.',
      ],
    },
    {
      heading: 'How long it is kept',
      paragraphs: [],
      bullets: [
        'Your account and what your household saves: until deleted.',
        'Sign-ins, emailed links and unfinished shop carts: until used or ended, or cleared after they expire, which takes at most 180 days.',
        'Text, pictures and ZIP codes sent only to get an answer: until it is given.',
        'Words of an ingredient searched for at a shop, with nothing saying whose they were: 30 days.',
        'Records of AI use, public recipe pages, removal requests, beta testers’ addresses and email you send us: until we delete them.',
        'IP addresses used to limit requests: in memory only, until cleared.',
        'What is sent to Google’s AI: up to 55 days at Google. Email we send: 30 days at Resend. Our backups, including of what was deleted: about 120 days. The companies above keep logs for periods of their own.',
      ],
    },
    {
      heading: 'Deleting your account',
      paragraphs: [
        'In Settings, “Delete my account” deletes your account, and the household with everything saved in it if you are its only member. If you are not, what you added stays with the household, no longer linked to you. Records of AI use stay without a link to you. Public recipe pages and removal requests stay.',
      ],
    },
    {
      heading: 'If you are in the EEA, the UK or Switzerland',
      paragraphs: [
        'Joshua Kindy is the controller. We rely on contract to run the service for you (without an email address there can be no account), and for the rest on our legitimate interests in a service that is safe, affordable and fair to creators.',
        'Your information is stored in the United States, and the companies above may handle it in other countries, where the law may protect it less than where you live.',
        'You have the right to request access to your information, its correction or deletion, a limit on its use, and a portable copy. You have the right to complain to your data protection authority and, in the UK, to us.',
        'You have the right to object to our use of your information based on legitimate interests.',
      ],
    },
    {
      heading: 'Changes',
      paragraphs: [`We may change this policy at any time. ${LATEST_VERSION}`],
    },
  ],
};
