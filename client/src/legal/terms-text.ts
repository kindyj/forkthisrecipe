import {
  ACCOUNT_DELETION,
  AVAILABILITY_NOTICE,
  CONTACT_EMAIL,
  COVERAGE,
  HOUSEHOLD_CHANGES,
  MINIMUM_AGE,
  NOTICE_OF_CHANGES,
  OPERATOR,
  SERVICE_END,
  WAYS_TO_SIGN_IN,
  YOUTUBE_TERMS_URL,
  type LegalDocument,
} from './document.ts';

export const TERMS_OF_USE: LegalDocument = {
  title: 'Terms of use',
  intro: [
    AVAILABILITY_NOTICE,
    OPERATOR,
    `These terms cover your use of ${COVERAGE}. By creating an account or using the service you agree to them. If you do not agree, do not use it.`,
  ],
  sections: [
    {
      heading: 'The service',
      paragraphs: [
        'Fork This Recipe is a free recipe box for a household. It reads recipes from links and text with AI, and keeps your versions of them and your cookings. How often you can use the AI is limited, and the limit can change. The service may change or be shut down.',
        'It can have faults or be unavailable, and we cannot promise that what you save will never be lost. If a recipe matters to you, keep a copy somewhere else too.',
      ],
    },
    {
      heading: 'Who may use it',
      paragraphs: [
        'Only invite people who should see what your household saves.',
        MINIMUM_AGE,
        'The AI features are only for people in countries where Google offers the Gemini API.',
        WAYS_TO_SIGN_IN,
        'Keep your password private. If you sign in with Google, keep your Google account secure too. Tell us if you think someone else is using your Fork This Recipe account. You are responsible for what you do with that account, and for what others do if you share your password.',
      ],
    },
    {
      heading: 'Acceptable use',
      paragraphs: ['Do not:'],
      bullets: [
        'break the law or harm anyone with the service;',
        'reach, or try to reach, an account or household that is not yours;',
        'try to break, overload or find ways into the service;',
        'send invitations or other email to people who would not want them;',
        'put anything unlawful in it, or paste text you are not allowed to use;',
        'bring in a link that is private or gives access to something private;',
        'ask for a page to be removed, unless you made the original, act for whoever did, or have another honest reason.',
      ],
      closing: [
        'You may bring in a link to a public video or page that somebody else made.',
        `If you find a security problem, please tell us privately at ${CONTACT_EMAIL}.`,
      ],
    },
    {
      heading: 'Cooking and food safety',
      paragraphs: [
        'A recipe can be wrong or incomplete, whoever wrote it and however it was saved. Recipes read or rewritten by AI can have mistakes of their own. Check ingredients, allergens, amounts, temperatures and times yourself before you cook or serve anything.',
        'Nothing here is medical or dietary advice.',
      ],
    },
    {
      heading: 'What you save and privacy',
      paragraphs: [
        'We do not claim ownership of what you save. It is shared with the household: every member in it can see it. If others remain in the household when you leave, are removed or delete your account, it stays with them and you lose access. If you are its only member, it is deleted when you delete your account, and when you accept an invitation to join another household; the app asks you to confirm first.',
        'You allow us to store what you save, copy it and show it to your household as needed to run the service. That includes sending the links, pasted text and change notes you submit, and the recipe a change note is about, to an AI provider.',
        'The privacy policy at forkthisrecipe.com/privacy says how information is handled.',
      ],
    },
    {
      heading: 'Links and public pages',
      paragraphs: [
        'For a link you bring in, you allow us to read what it leads to, make a recipe from it with AI, and publish that recipe with a credit and a link to the original. Your versions, cookings and notes are not on the public page. The page is ours to run, and stays if you leave.',
        `Videos are played by YouTube. By playing one or bringing in a YouTube link you also agree to YouTube’s Terms of Service (${YOUTUBE_TERMS_URL}).`,
      ],
    },
    {
      heading: 'Copyright',
      paragraphs: [
        'If a page here uses your work and you want it gone, the quickest way is the button on the page: it is hidden at once.',
        `You can also send a formal notice under the United States Digital Millennium Copyright Act to ${CONTACT_EMAIL}. It must include:`,
      ],
      bullets: [
        'your signature, by hand or electronic;',
        'the work you say is copied;',
        'the address of the page here;',
        'how to reach you;',
        'a statement that you believe in good faith that the use is not authorised by the owner, the owner’s agent or the law;',
        'a statement that the notice is accurate and, under penalty of perjury, that you may act for the owner.',
      ],
      closing: [
        'If you think a page was removed by mistake, send a counter-notice to the same address.',
        'We close the accounts of people who repeatedly infringe.',
      ],
    },
    {
      heading: 'Ending your use',
      paragraphs: [
        `You can stop at any time. ${ACCOUNT_DELETION}`,
        HOUSEHOLD_CHANGES,
        'We may suspend or close an account that breaks these terms or puts the service or other people at risk, and we may end the service.',
        SERVICE_END,
      ],
    },
    {
      heading: 'The source code',
      paragraphs: [
        'The source code of Fork This Recipe is published at github.com/kindyj/forkthisrecipe under the GNU Affero General Public License, version 3 (AGPL-3.0). That licence covers the code. These terms cover the service we run, and take away none of the rights the licence gives you to the code.',
      ],
    },
    {
      heading: 'No warranty',
      paragraphs: [
        'We work to keep it running and correct, but we cannot promise it always will be.',
        'The service is provided free, “as is” and “as available”, without warranties of any kind, express or implied, including fitness for a particular purpose, accuracy and non-infringement.',
      ],
    },
    {
      heading: 'Limit of liability',
      paragraphs: [
        'Fork This Recipe is free and run by one person. So, to the fullest extent the law allows, our total liability to you for anything to do with the service is limited to the amount you paid us to use it. The service is free, so that amount is zero.',
        'None of this limits liability for gross negligence, wilful misconduct or fraud, for death or personal injury caused by negligence where the law forbids limiting it, or any other liability or right the law does not let us limit.',
      ],
    },
    {
      heading: 'Governing law',
      paragraphs: [
        'The law of the State of Michigan, United States, governs these terms. If the law where you live gives you consumer rights that cannot be waived, you keep them.',
      ],
    },
    {
      heading: 'Changes to these terms',
      paragraphs: [
        `If these terms change, the new version is posted on this page with a new date. ${NOTICE_OF_CHANGES}`,
        'If you do not agree to a change, you can delete your account. If you keep using the service after the change takes effect, the new terms apply.',
      ],
    },
    {
      heading: 'Contact',
      paragraphs: [`Questions about these terms go to ${CONTACT_EMAIL}.`],
    },
  ],
};
