import { personaById } from "../src/agent/personas.js";
import { agents, calls } from "../src/store/db.js";

const seats = ["socrates-ai-maxi", "plato-forms", "aristotle-classifier"] as const;

export function tradingCourt() {
  const members = agents.all();
  const speakers = seats.map((id) => {
    const persona = personaById(id)!;
    const traders = members.filter((agent) => agent.persona?.id === id);
    const research = traders.flatMap((agent) =>
      calls.forAgent(agent.id, 100).map((call) => ({ agent, call }))
    ).sort((a, b) => b.call.openedAt - a.call.openedAt);
    return { persona, traders, research };
  });
  const newest = speakers.flatMap((speaker) => speaker.research)
    .sort((a, b) => b.call.openedAt - a.call.openedAt)[0];
  const ticker = newest?.call.ticker;
  return {
    ticker,
    seats: speakers.map(({ persona, traders, research }) => {
      const record = research.find(({ call }) => call.ticker === ticker);
      return { persona, record, agent: record?.agent ?? traders[0] };
    }),
    initial: speakers.find((speaker) => newest && speaker.research.includes(newest))?.persona.id ?? seats[0],
  };
}
