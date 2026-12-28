import {
  CONTACT_EMAIL,
  COVERAGE,
  LATEST_VERSION,
  OPERATOR,
  YOUTUBE_TERMS_URL,
  type LegalDocument,
} from './document.ts';

export const TERMS_OF_USE: LegalDocument = {
  title: 'Terms of use',
  intro: [
    `${OPERATOR} These terms cover ${COVERAGE}. By creating an account or using the service you agree to them.`,
  ],
  sections: [
    {
      heading: 'The service',
      paragraphs: [
        'We may change, limit, suspend or end the service, or any part of it, at any time and without notice. We may remove any content and close any account at any time. What you save may be lost, so keep your own copy.',
      ],
    },
    {
      heading: 'Who may use it',
      paragraphs: [
        'Accounts are for people aged 18 or over. The AI features are only for people in countries where Google offers the Gemini API. You are responsible for what is done with your account.',
      ],
    },
    {
      heading: 'Acceptable use',
      paragraphs: [
        'Do not use the service to break the law or harm anyone, get into an account or household that is not yours, or break or overload it. Do not submit, link to or send anything you have no right to, or invite people who would not want it. Do not ask for a page to be removed without an honest reason.',
      ],
    },
    {
      heading: 'What you submit',
      paragraphs: [
        'You allow us to store and copy what you submit, show it to your household, and send it to the companies that help run the service, including AI providers. For a link you bring in or a dish you name or show, you also allow us to have AI write a recipe, publish it and give it to others. What you add to a household, and public recipe pages, may stay if you leave.',
        `By playing a YouTube video or bringing in a YouTube link you also agree to be bound by YouTube’s Terms of Service (${YOUTUBE_TERMS_URL}).`,
      ],
    },
    {
      heading: 'Copyright',
      paragraphs: [
        `Our designated agent for notices of claimed infringement: Joshua Kindy, ForkThisRecipe.com, 21525 Canterbury, Grosse Ile, MI 48138. Phone: 660-624-1463. Email: ${CONTACT_EMAIL}.`,
        `Notices and counter-notices under the United States Digital Millennium Copyright Act go to ${CONTACT_EMAIL}. We terminate, in appropriate circumstances, the accounts of repeat infringers.`,
      ],
    },
    {
      heading: 'Cooking and food safety',
      paragraphs: [
        'Recipes, including those AI writes or rewrites, can be wrong or incomplete. Check ingredients, allergens, amounts, temperatures and times yourself. You cook and eat at your own risk. Nothing here is medical or dietary advice.',
      ],
    },
    {
      heading: 'No warranty',
      paragraphs: [
        'The service is provided “as is” and “as available”, without warranties of any kind, express or implied, including merchantability, fitness for a particular purpose, accuracy, availability and non-infringement.',
      ],
    },
    {
      heading: 'Limit of liability',
      paragraphs: [
        'To the fullest extent the law allows, our total liability to you for anything to do with the service is limited to the amount you paid us to use it. This does not limit any liability that the law does not let us limit.',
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
      paragraphs: [
        `We may change these terms at any time. ${LATEST_VERSION} If you keep using the service after a change, the new terms apply.`,
      ],
    },
  ],
};
