/**
 * Says how a screen is arranged. The small document has no layout, so this reads what the styles
 * ask for: react-native-web keeps them in a sheet of one-property classes.
 */
import { StyleSheet } from 'react-native-web';

import type { SmallNode } from './small-document';

function hasStyle(node: SmallNode, property: string, value: string): boolean {
  const sheet = StyleSheet.getSheet().textContent;
  const classes = node.attributes.get('class')?.split(' ') ?? [];
  return classes.some((name) => {
    const rule = sheet.split(`.${name}{`)[1]?.split('}')[0];
    return rule?.split(';').includes(`${property}:${value}`);
  });
}

/** The element whose children stand beside each other and start with these words, in this order. */
export function findRow(page: SmallNode, starts: readonly string[]): SmallNode | undefined {
  return page.all.find(
    (node) =>
      hasStyle(node, 'flex-direction', 'row') &&
      starts.every((words, index) => node.childNodes[index]?.textContent.trim().startsWith(words)),
  );
}

/** Whether an element whose own words are exactly these is given the style. */
export const isStyled = (page: SmallNode, words: string, property: string, value: string) =>
  page.all.some((node) => node.textContent === words && hasStyle(node, property, value));

/** The words of the areas that what is in them can take its height from. */
export const measuredAreas = (page: SmallNode): string[] =>
  page.all
    .filter((node) => hasStyle(node, 'container-type', 'size'))
    .map(({ textContent }) => textContent.trim());

const elementsKeptInView = (page: SmallNode) =>
  page.all.filter((node) => hasStyle(node, 'position', 'sticky'));

/** Whether something stays on the page and each element that does is given the style. */
export const isKeptInViewStyled = (page: SmallNode, property: string, value: string) => {
  const kept = elementsKeptInView(page);
  return kept.length > 0 && kept.every((node) => hasStyle(node, property, value));
};

export const keptInView = (page: SmallNode): string[] =>
  elementsKeptInView(page).map(({ textContent }) => textContent.trim());
