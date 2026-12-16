/** The setup chat's pure parts: no DOM, so they are unit tested. */

/** What the organizer must still give, as the agent would ask it. */
const NEED: Record<string, string> = { "the date": "when it is", "the venue": "the venue's name (the place itself, like Eko Hotel or Terra Kulture, not only the city)", "how many tickets": "how many tickets you're selling", "the ticket price": "the ticket price" };
export const askFor = (msg: string) => {
  const parts = Object.keys(NEED).filter((k) => msg.includes(k)).map((k) => NEED[k]!);
  return parts.length ? `Almost there! I still need to know ${parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : parts[0]}.` : msg.replace(/^Tell Stubb /, "Almost there! Tell me ").replace(/, and it will draft the rest\.$/, ".");
};
/** The conversation as one message for the agent: the server reads at most 600 characters, so the first message and the latest changes are kept. */
export const fitSaid = (said: string[]) => {
  let parts = said.slice();
  while (parts.length > 1 && parts.join("\n").length > 600) parts = [parts[0]!, ...parts.slice(2)];
  return parts.join("\n").slice(0, 600);
};

