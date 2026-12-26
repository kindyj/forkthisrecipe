/** Whether a host is one of these names or is under one. */
export function isWithinAny(host: string, names: string[]): boolean {
  const bare_host = host.replace(/\.$/, '');
  return names.some((name) => bare_host === name || bare_host.endsWith(`.${name}`));
}
