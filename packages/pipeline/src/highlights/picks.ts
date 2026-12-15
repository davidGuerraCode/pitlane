import type { Candidates, Highlights } from "../schemas.ts";

/** A pick may trim its candidate or nudge an edge by this much. */
const SLACK_SEC = 2;

/** Why the picks do not fit the candidates (Spanish, shown on the card or the form), or null. */
export function validateHighlights(h: Highlights, { candidates }: Candidates): string | null {
  const seen = new Set<string>();
  for (const p of h.picks) {
    const c = candidates.find((x) => x.id === p.candidateId);
    if (!c) return `el candidato ${p.candidateId} no existe`;
    if (seen.has(c.id)) return `candidato repetido: ${c.id}`;
    seen.add(c.id);
    if (p.start < c.start - SLACK_SEC || p.end > c.end + SLACK_SEC || p.end <= p.start)
      return `el momento ${p.start}–${p.end} s está fuera de los candidatos (${c.id}: ${c.start}–${c.end} s)`;
  }
  return null;
}

const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** "Usar los mejores sin Claude": the three best-scored candidates, in time order, for the user to edit. */
export function fallbackHighlights({ candidates }: Candidates, title: string): Highlights {
  const best = [...candidates].sort((a, b) => b.score - a.score || a.start - b.start).slice(0, 3);
  const picks = best
    .sort((a, b) => a.start - b.start)
    .map((c, i) => ({
      candidateId: c.id,
      start: c.start,
      end: c.end,
      hook: c.reasons[0] ? capitalize(c.reasons[0]) : `Momento ${i + 1}`,
      title: `${title} — ${i + 1}`.slice(0, 60),
    }));
  return { picks, approved: false };
}
