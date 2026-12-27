/** Such as $3.50. The number is written as it is, never rounded: Kroger's prices may not be changed. */
export function usdWords(price_usd: number): string {
  const [dollars, cents = ''] = String(price_usd).split('.');
  return `$${dollars}.${cents.padEnd(2, '0')}`;
}
