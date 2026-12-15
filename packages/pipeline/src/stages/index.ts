import type { Stage } from "../runner.ts";
import { audioStage } from "./audio.ts";
import { captionsStage } from "./captions.ts";
import { colorStage } from "./color.ts";
import { previewStage, renderStage } from "./compose.ts";
import { cutSilencesStage } from "./cut-silences.ts";
import { highlightsStage } from "./highlights.ts";
import { ingestStage } from "./ingest.ts";
import { reframeStage } from "./reframe.ts";
import { transcribeStage } from "./transcribe.ts";

/** Pipeline up to the human review. `render` runs only after `approve`. */
export const STAGES: Stage[] = [
  ingestStage,
  transcribeStage,
  highlightsStage,
  cutSilencesStage,
  reframeStage,
  colorStage,
  captionsStage,
  audioStage,
  previewStage,
];
export const RENDER: Stage = renderStage;

export { approve } from "./compose.ts";
export { candidatesFile, signalsFile } from "./highlights.ts";
export { loadReframe, reframeFile } from "./reframe.ts";
export {
  audioStage,
  captionsStage,
  colorStage,
  cutSilencesStage,
  highlightsStage,
  ingestStage,
  previewStage,
  reframeStage,
  renderStage,
  transcribeStage,
};
