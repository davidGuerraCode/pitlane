import { Composition } from "remotion";
import { CaptionsOverlay, type OverlayProps } from "./CaptionsOverlay.tsx";

export const COMPOSITION_ID = "CaptionsOverlay";

export function Root() {
  return (
    <Composition
      id={COMPOSITION_ID}
      component={CaptionsOverlay}
      width={1080}
      height={1920}
      fps={30}
      durationInFrames={30}
      defaultProps={
        {
          captions: { style: {} as OverlayProps["captions"]["style"], captions: [] },
          fontDataUrl: null,
          durationSec: 1,
        } satisfies OverlayProps
      }
      calculateMetadata={({ props }) => ({ props })}
    />
  );
}
