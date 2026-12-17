import type { RunnerEvent } from "@pitlane/pipeline";

/**
 * A run that failed before any stage (stage "-": e.g. the project is busy in a terminal) has no stage to mark failed,
 * so the page shows it instead. Cleared by the next stage event.
 */
export function jobError(events: RunnerEvent[]): string | null {
  const last = events.at(-1);
  return last?.stage === "-" && last.type === "fail" ? (last.detail ?? "la ejecución falló") : null;
}
