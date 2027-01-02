/** Elements that search suggestions have no use for. An `svg` stays, which can be a logo. */
const TAKEN_OUT = 'link, meta, base, template, iframe, frame, object, embed, math, animate, set';

/**
 * Puts somebody else's HTML in a frame that has loaded an empty page of our own. Our content policy
 * holds in the frame and refuses styles that are written in HTML, so they are taken out of it and
 * set by script, which the policy allows: in the frame they can reach nothing but what it shows.
 */
export function fillFrame(frame: HTMLIFrameElement, html: string): void {
  const { contentDocument: shown, contentWindow } = frame;
  if (!shown || !contentWindow) throw new Error('The frame shows a page of another site.');
  // A page that is only parsed loads nothing and runs nothing.
  const page = new DOMParser().parseFromString(html, 'text/html');
  for (const element of page.querySelectorAll(TAKEN_OUT)) element.remove();
  setLinksApart(page);

  // A style sheet belongs to the page whose window made it.
  const { CSSStyleSheet: FrameStyleSheet } = contentWindow as Window & typeof globalThis;
  shown.adoptedStyleSheets = ['body { margin: 0 }', ...takeStyleSheets(page)].map((text) => {
    const sheet = new FrameStyleSheet();
    sheet.replaceSync(text);
    return sheet;
  });
  const own_styles = takeOwnStyles(page);
  shown.body.replaceChildren(...page.head.childNodes, ...page.body.childNodes);
  for (const [element, text] of own_styles) element.style.cssText = text;
}

function setLinksApart(page: Document) {
  for (const link of page.querySelectorAll('a, area')) {
    if (!/^https:\/\//i.test(link.getAttribute('href') ?? '')) link.removeAttribute('href');
    link.removeAttribute('xlink:href');
    link.removeAttribute('ping');
    link.setAttribute('target', '_blank');
    link.setAttribute('rel', 'noopener noreferrer');
  }
}

/** Takes every `<style>` out of a page, and gives their texts. */
function takeStyleSheets(page: Document): string[] {
  return [...page.querySelectorAll('style')].map((element) => {
    element.remove();
    return element.textContent;
  });
}

/** Takes the `style` of every element off it, and gives them. */
function takeOwnStyles(page: Document) {
  return [...page.querySelectorAll<HTMLElement | SVGElement>('[style]')].map((element) => {
    const text = element.getAttribute('style') ?? '';
    element.removeAttribute('style');
    return [element, text] as const;
  });
}
