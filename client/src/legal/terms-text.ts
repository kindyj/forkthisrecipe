import {
  CHANGES,
  CONTACT_EMAIL,
  COVERAGE,
  MINIMUM_AGE,
  OPERATOR,
  YOUTUBE_TERMS_URL,
  type LegalDocument,
} from './document.ts';

export const TERMS_OF_USE: LegalDocument = {
  title: 'Terms of use',
  intro: [
    OPERATOR,
    `These terms cover ${COVERAGE}. By creating an account or using the service you agree to them. If you do not agree, do not use it.`,
  ],
  sections: [
    {
      heading: 'The service',
      paragraphs: [
        'We may change, limit, suspend or end the service, or how much you can use the AI, at any time and without notice. We may remove any content and close any account at any time.',
        'What you save may be lost. Keep your own copy of anything that matters to you.',
      ],
    },
    {
      heading: 'Who may use it',
      paragraphs: [
        MINIMUM_AGE,
        'The AI features are only for people in countries where Google offers the Gemini API.',
        'You are responsible for what is done with your account and for keeping it secure.',
      ],
    },
    {
      heading: 'Acceptable use',
      paragraphs: ['Do not:'],
      bullets: [
        'break the law or harm anyone with the service;',
        'reach, or try to reach, an account or household that is not yours;',
        'try to break, overload or find ways into the service;',
        'send invitations to people who would not want them;',
        'submit anything unlawful, or send text or pictures you are not allowed to use;',
        'bring in a link that is private or gives access to something private;',
        'ask for a page to be removed, unless you made the original, act for whoever did, or have another honest reason.',
      ],
    },
    {
      heading: 'What you submit',
      paragraphs: [
        'You allow us to store and copy what you submit, show it to your household, and send it to the companies that help run the service, including an AI provider. What you add to a household stays with it if you leave.',
        'For a link you bring in, you also allow us to read what it leads to, make a recipe from it with AI, and publish that recipe with a credit and a link to the original. The public page is ours to run, and may stay if you leave.',
        'For a dish you name or show in a picture, you also allow us to have AI write a recipe for it, publish it and give it to others. The public page is ours to run, and may stay if you leave.',
        `Videos are played by YouTube. By playing one or bringing in a YouTube link you also agree to YouTube’s Terms of Service (${YOUTUBE_TERMS_URL}).`,
      ],
    },
    {
      heading: 'Copyright',
      paragraphs: [
        `To ask for a public recipe page to be removed, use the button on it, or write to ${CONTACT_EMAIL} if it has none.`,
        `A notice under the United States Digital Millennium Copyright Act goes to ${CONTACT_EMAIL} and must include:`,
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
        'A counter-notice goes to the same address.',
        'We terminate, in appropriate circumstances, the accounts of people who repeatedly infringe.',
      ],
    },
    {
      heading: 'Cooking and food safety',
      paragraphs: [
        'A recipe can be wrong or incomplete, whoever wrote it. Recipes read or rewritten by AI can have mistakes of their own. Check ingredients, allergens, amounts, temperatures and times yourself before you cook or serve anything. You cook and eat at your own risk.',
        'Nothing here is medical or dietary advice.',
      ],
    },
    {
      heading: 'No warranty',
      paragraphs: [
        'The service is provided free, “as is” and “as available”, without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, accuracy, availability and non-infringement.',
      ],
    },
    {
      heading: 'Limit of liability',
      paragraphs: [
        'To the fullest extent the law allows, our total liability to you for anything to do with the service is limited to the amount you paid us to use it. The service is free, so that amount is zero.',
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
      heading: 'Changes',
      paragraphs: [CHANGES, 'If you keep using the service after a change, the new terms apply.'],
    },
  ],
};
