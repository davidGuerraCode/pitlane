import { Composition } from "remotion";
import { CaptionsOverlay, type OverlayProps } from "./CaptionsOverlay.tsx";
import { Thumbnail, type ThumbnailProps } from "./Thumbnail.tsx";

export const COMPOSITION_ID = "CaptionsOverlay";

export function Root() {
  return (
    <>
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
      <Composition
        id="Thumbnail"
        component={Thumbnail}
        width={1080}
        height={1920}
        fps={30}
        durationInFrames={1}
        defaultProps={
          {
            frame: "",
            title: "",
            style: {} as ThumbnailProps["style"],
            fontDataUrl: null,
          } satisfies ThumbnailProps
        }
      />
    </>
  );
}
