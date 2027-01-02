import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isQueryWithinOther } from './links.ts';

const PAGE = 'https://blog.example.com/pancakes';

for (const [name, one, other, is_within] of [
  ['a page without a query and one with', '', '?id=1', true],
  ['a parameter more', '?id=1', '?id=1&a=1', true],
  ['the parameters in another order', '?id=1&a=1', '?a=1&id=1', true],
  ['a parameter each that the other lacks', '?id=1&b=1', '?id=1&a=1', false],
  ['a second value of a parameter', '?id=1', '?id=1&id=2', false],
  ['the same value twice', '?id=1', '?id=1&id=1', false],
  ['the same two values and a parameter more', '?id=1&id=2', '?id=1&a=1&id=2', true],
  ['the same two values in another order', '?id=1&id=2', '?id=2&id=1', false],
  ['one value written in two ways', '?q=a%20b~%c3%a9', '?q=a+b%7E%C3%A9', true],
  ['an encoded plus sign and a space', '?q=a%2Bb', '?q=a+b', false],
  ['two values that are not valid UTF-8', '?q=%FF', '?q=%FE', false],
  ['a value that is not valid UTF-8 and its stand-in', '?q=%FF', '?q=%EF%BF%BD', false],
  ['two names that are not valid UTF-8', '?%FF=1', '?%FE=1', false],
  ['the same value that is not valid UTF-8', '?q=%FF', '?q=%ff&a=1', true],
  ['a parameter with no value', '?print', '?print=&&a=1', true],
  ['an equals sign in a value', '?q=a=b', '?q=a=c', false],
] as const) {
  test(`${name}: ${is_within ? 'one query is within the other' : 'neither query is within the other'}`, () => {
    assert.equal(isQueryWithinOther(PAGE + one, PAGE + other), is_within);
    assert.equal(isQueryWithinOther(PAGE + other, PAGE + one), is_within);
  });
}
