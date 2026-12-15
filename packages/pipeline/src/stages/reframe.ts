import type { Stage } from "../runner.ts";

/** Placeholder until the stage lands: skipped, so the pipeline keeps running. */
export const reframeStage: Stage = {
  name: "reframe",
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
