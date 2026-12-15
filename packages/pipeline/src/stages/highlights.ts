import type { Stage } from "../runner.ts";

/** Placeholder until the stage lands: skipped, so the pipeline keeps running. */
export const highlightsStage: Stage = {
  name: "highlights",
  version: 1,
  async skip() {
    return "pendiente de implementar";
  },
  async inputs() {
    return [];
  },
  async run() {
    return [];
  },
};
