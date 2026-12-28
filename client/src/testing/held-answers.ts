/**
 * Keeps back the server's answers to one kind of request until the test lets them go. Call it before
 * the screen is opened, which takes the server's `send` as it then is.
 */
export function holdAnswers(server: { send: typeof fetch }, held_method: string) {
  const { send } = server;
  const waiting: (() => void)[] = [];
  const hold = {
    /** While set, a new request of that kind is kept back. */
    is_holding: true,
    letGo: () => waiting.splice(0).forEach((answer) => answer()),
  };
  server.send = async (url, init) => {
    const is_held = hold.is_holding && (init?.method ?? 'GET') === held_method;
    if (is_held) await new Promise<void>((resolve) => waiting.push(resolve));
    return send(url, init);
  };
  return hold;
}
