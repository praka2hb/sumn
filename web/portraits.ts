import { personaById } from "../src/agent/personas.js";

export function portraitUrl(personaId: string | null | undefined): string | null {
  if (!personaId || !personaById(personaId)) return null;
  return `/portraits/${personaId}.webp?v=ancient`;
}
