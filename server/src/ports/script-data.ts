/**
 * Every object in the JSON a page carries for its scripts that has this value under this key, in the
 * order they come and from the outside in.
 */
export function* findInScripts(html: string, key: string, value: string): Generator<object> {
  for (const block of jsonBlocks(html)) {
    if (!block.includes(`"${value}"`)) continue;
    for (const node of nodesOf(parseJson(block))) {
      if (Object.hasOwn(node, key) && Reflect.get(node, key) === value) yield node;
    }
  }
}

/** What is in each `<script type="application/json">`. One that never closes ends the search. */
function* jsonBlocks(html: string): Generator<string> {
  const opening_tag = /<script\s[^<>]*>/gi;
  for (let tag = opening_tag.exec(html); tag; tag = opening_tag.exec(html)) {
    const end = html.indexOf('</script', opening_tag.lastIndex);
    if (end === -1) return;
    if (tag[0].includes('type="application/json"')) yield html.slice(opening_tag.lastIndex, end);
    opening_tag.lastIndex = end;
  }
}

/** Every object in a value, from the outside in, however deep it goes. */
function* nodesOf(root: unknown): Generator<object> {
  let level = [root];
  while (level.length > 0) {
    const next_level: unknown[] = [];
    for (const value of level) {
      if (typeof value !== 'object' || value === null) continue;
      if (!Array.isArray(value)) yield value;
      for (const child of Object.values(value)) next_level.push(child);
    }
    level = next_level;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
