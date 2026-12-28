import {
  CHANGES,
  COVERAGE,
  GOOGLE_PRIVACY_URL,
  MINIMUM_AGE,
  OPERATOR,
  type LegalDocument,
} from './document.ts';

export const PRIVACY_POLICY: LegalDocument = {
  title: 'Privacy policy',
  intro: [OPERATOR, `This policy covers ${COVERAGE}.`],
  sections: [
    {
      heading: 'What we collect',
      paragraphs: [],
      bullets: [
        'Your email address, and your password in scrambled form.',
        'If you sign in with Google: your email address and the number that identifies your Google account, which we store, and whether Google has verified the address and whether it is a work or school account, which we only check.',
        'Who is in your household and when each member joined, and the address of each person invited and who invited them.',
        'The recipes, versions and cookings your household saves, with their dates and times, your clock’s difference from UTC, verdicts and notes, where you say a recipe is from, and which member added each.',
        'For a recipe from a link: the link, the original’s title, if it has one, its creator’s name and page, the recipe as rewritten by AI, with ingredients and amounts corrected as members reported them, and which member brought it in first.',
        'Each mistake reported in a recipe from a link: what was reported, its outcome, when, and which member reported it.',
        'For a dish you name or show in a picture: the dish’s name, its maker’s name, and the recipe AI writes for it.',
        'The latest AI check of a version: its summary, its findings and when it was made.',
        'Each use of the AI: who, when, what kind, the allowance and model, the amount of text, pictures or video, and any web searches made for it.',
        'The products you choose for a Kroger cart, whether they are for pickup or delivery, and which recipe they are for.',
        'If you look for a Kroger store: the ZIP code you enter and the store you choose, which we pass to Kroger and do not store on our server.',
        'The email addresses of beta testers, which we may add before they sign up, and when each was added.',
        'Requests to remove a page: the reason, the time, and an email address if one is given.',
        'Scrambled codes for sign-ins and for the links we email.',
        'Your IP address, and what kind of browser or device you use.',
      ],
      closing: [
        'You or the person who invites you give us this, your device sends it, or it is made as you use the service; Google, YouTube and the pages you link to supply the rest.',
        'We use this to provide the service, keep it safe, count its costs and credit creators. The IP address is used to limit repeated requests.',
      ],
    },
    {
      heading: 'Who receives it',
      paragraphs: [],
      bullets: [
        'Your household: everything saved in it, and its members’ email addresses and joining dates. An invitation shows your email address to the person invited.',
        'Google Gemini, an AI service: the video link, the text of the web page, or the words and the video file of an Instagram or Facebook post, when you bring in a link or report a mistake in a recipe from one; the text you paste; the name of a dish you type; the pictures you have a recipe read from; when you log a cooking with a change note, that note and the recipe; and, when you have a version checked, that version and an earlier one. To write a recipe for a dish, Google may search the web for it. We do not add your name or email address, but anything in the text, note or pictures is sent. We use Google’s paid service: Google does not use this to improve its products, keeps what is sent and what comes back for up to 55 days to detect abuse, and its staff may look at something that is flagged. It may be held outside the United States.',
        `YouTube: we use YouTube API Services. YouTube is sent the link of a video you bring in. If you play a video, YouTube receives your IP address and which video it is, and may store or read information in your browser and collect information about you across sites. Google’s privacy policy is at ${GOOGLE_PRIVACY_URL}.`,
        'Facebook, if you bring in a Facebook link or report a mistake in a recipe from one: the link.',
        'Instagram, if you bring in an Instagram link or report a mistake in a recipe from one: the link.',
        'Kroger: the names of a recipe’s ingredients, as searches, when you open the page for adding them to a Kroger cart, with the Kroger store you chose, if any; the ZIP code you enter to find a store; and the products you choose and whether they are for pickup or delivery, if you go on to add them, which go into your cart under your own Kroger sign-in. That page shows product pictures that your device loads from Kroger, so Kroger receives your IP address and your kind of browser or device, and may set cookies.',
        'Google, if you sign in with Google: that you are signing in here. Google also provides our mailbox and so holds what you email us.',
        'Microsoft Azure, which hosts the server and database in the United States: everything we store, your IP address and your kind of browser or device.',
        'Cloudflare, which carries traffic to the site: everything sent between you and the site, including your password, your IP address and your kind of browser or device, and your browser’s reports of failed connections. It also forwards what you email us to our mailbox. It has servers outside the United States.',
        'Resend, which sends our email through Amazon Web Services: the address and the message.',
      ],
      closing: ['We may disclose information when the law requires it.'],
    },
    {
      heading: 'Public recipe pages',
      paragraphs: [
        'A recipe from a link gets a page that anybody can open. It shows the recipe as rewritten by AI, with ingredients and amounts corrected as members reported them, the original’s title, if it has one, its creator’s name and page, and the link itself. It does not show who brought it in, or your versions, cookings or notes.',
        'A recipe AI writes for a dish you name or show in a picture also gets a page that anybody can open, and is given to others who ask for that dish. It shows the recipe, the dish and its maker.',
      ],
    },
    {
      heading: 'Cookies and storage on your device',
      paragraphs: [
        'We set no cookies of our own. Microsoft Azure and Cloudflare may set cookies that are needed to deliver the site. We store these on your device:',
      ],
      bullets: [
        'the code that keeps you signed in, and after you sign out, until our server confirms it;',
        'your choice of dark or light;',
        'the Kroger store you choose, and your choice of pickup or delivery;',
        'the website’s own files;',
        'the public recipe you chose to save before signing in;',
        'three random codes while you sign in with Google.',
      ],
    },
    {
      heading: 'How long it is kept',
      paragraphs: [],
      bullets: [
        'A sign-up link lasts 24 hours, a password-reset link 1 hour, an invitation 7 days and a sign-in 180 days. An expired one is cleared when the next of its kind is made.',
        'Your account: until it is deleted. What a household saves: until a member deletes it or the household is deleted.',
        'Records of AI use, public recipe pages (a removed one is hidden, not deleted, except that a removed recipe AI wrote for a dish is deleted and only the dish’s and maker’s names are kept), removal requests and beta testers’ addresses: until we delete them.',
        'IP addresses used to limit requests: in memory only, for limits of 15 minutes or an hour, until cleared as later requests are counted. Microsoft Azure and Cloudflare may keep their own logs.',
        'Text you paste, and pictures you have a recipe read from: not stored by us.',
        'Of what you type to name a dish, we store only the dish’s name and its maker’s.',
        'The ZIP code you enter and the Kroger store you choose: not stored on our server.',
        'Copies of our email at Resend: 30 days when this was written.',
        'The products you choose for a Kroger cart, whether they are for pickup or delivery, and which recipe they are for: until you come back from Kroger, signed in here. Otherwise they expire after 10 minutes, and are cleared by the time the next such request is made.',
        'Backups of everything we store, including what has since been deleted: about 120 days.',
      ],
    },
    {
      heading: 'Deleting your account',
      paragraphs: [
        'Go to Settings and choose “Delete my account”. This deletes your email address, password, Google account number, sign-ins and place on the beta-tester list. If you are the only member of your household, it also deletes the household and everything saved in it. If you are not, what you added stays with the household and is no longer linked to you.',
        'Records of AI use stay without a link to you. Public recipe pages stay, and so do removal requests with any email address given in them.',
      ],
    },
    {
      heading: 'If you are in the EEA, the UK or Switzerland',
      paragraphs: [
        'Joshua Kindy is the controller of your information, and the contact address is at the top. The recipients and the time each thing is kept are listed above.',
        'We use what you give us to provide the service you ask for (contract; without an email address there can be no account). We limit requests, send invitations, count costs, choose beta testers, publish and credit recipes from links, publish recipes for dishes, and handle removal requests on the basis of our legitimate interests in a service that is safe, affordable and fair to creators.',
        'You give your information directly to us in the United States, where it is stored and where the law may protect it less than where you live.',
        'You have the right to access your information, to have it corrected or deleted, to restrict its use, and to receive it in a portable form. You also have the right to complain to your data protection authority.',
        'You have the right to object to our use of your information based on legitimate interests.',
      ],
    },
    { heading: 'Age', paragraphs: [MINIMUM_AGE] },
    { heading: 'Changes', paragraphs: [CHANGES] },
  ],
};
