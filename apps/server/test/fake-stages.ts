import { setTimeout as sleep } from "node:timers/promises";
import type { Stage } from "@pitlane/pipeline";

/** Two quick stages that record every run; `slow` holds the first stage for `ms`. */
export function fakeStages(opts: { ms?: number } = {}) {
  const log: { stage: string; start: number; end: number }[] = [];
  const make = (name: string): Stage => ({
    name,
    version: 1,
    inputs: async () => [String(Date.now())],
    run: async () => {
      const start = Date.now();
      await sleep(name === "a" ? (opts.ms ?? 0) : 0);
      log.push({ stage: name, start, end: Date.now() });
      return [];
    },
  });
  return { stages: [make("a"), make("b")], log };
}
