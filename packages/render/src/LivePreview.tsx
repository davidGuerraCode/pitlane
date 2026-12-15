import { useMemo } from "react";
import { AbsoluteFill, OffthreadVideo, Sequence, useCurrentFrame } from "remotion";
import { objectPositionX, toOutputKeyframes, xAt } from "../../pipeline/src/reframe/crop.ts";
import type { CropPoint } from "../../pipeline/src/reframe/track.ts";
import type { Captions, Range } from "../../pipeline/src/schemas.ts";
import { CaptionsOverlay } from "./CaptionsOverlay.tsx";

export type LivePreviewProps = {
  proxyUrl: string;
  keep: Range[];
  fps: number;
  captions: Captions | null;
  fontDataUrl: string | null;
  /** Reframe track (source time), manual offset and source aspect (w/h); null = centered. */
  crop?: PreviewCrop | null;
};

export type PreviewCrop = { keyframes: CropPoint[]; offsetX: number; aspect: number };

const CENTERED = "50% 50%";

/** object-position for output-time keyframes at output time t. */
function positionAt(outputKeyframes: CropPoint[], offsetX: number, aspect: number, t: number): string {
  return `${Number(objectPositionX(xAt(outputKeyframes, t) + offsetX, aspect).toFixed(3))}% 50%`;
}

/** CSS object-position showing the same 9:16 window as the render at output `frame`. */
export function cropPosition(crop: PreviewCrop | null | undefined, keep: Range[], fps: number, frame: number): string {
  if (!crop) return CENTERED;
  return positionAt(toOutputKeyframes(crop.keyframes, keep), crop.offsetX, crop.aspect, frame / fps);
}

export type PreviewSequence = { from: number; durationInFrames: number; trimBefore: number; trimAfter: number };

/** Keep ranges as back-to-back sequences, on the same frame grid as snapKeep / the final render. */
export function sequencesFor(keep: Range[], fps: number): PreviewSequence[] {
  let from = 0;
  const out: PreviewSequence[] = [];
  for (const k of keep) {
    const trimBefore = Math.round(k.start * fps);
    const trimAfter = Math.round(k.end * fps);
    const durationInFrames = trimAfter - trimBefore;
    if (durationInFrames <= 0) continue;
    out.push({ from, durationInFrames, trimBefore, trimAfter });
    from += durationInFrames;
  }
  return out;
}

export const totalFrames = (keep: Range[], fps: number) =>
  Math.max(
    1,
    sequencesFor(keep, fps).reduce((n, s) => n + s.durationInFrames, 0),
  );

/** Instant preview in the browser: the proxy, cut by `keep`, center-cropped to 9:16, with the caption layer. */
export function LivePreview({ proxyUrl, keep, fps, captions, fontDataUrl, crop }: LivePreviewProps) {
  const frame = useCurrentFrame();
  // Map the track onto the reel's timeline once per change; per frame only the interpolation runs.
  const outputKeyframes = useMemo(() => (crop ? toOutputKeyframes(crop.keyframes, keep) : []), [crop, keep]);
  const objectPosition = crop ? positionAt(outputKeyframes, crop.offsetX, crop.aspect, frame / fps) : CENTERED;
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {sequencesFor(keep, fps).map((s) => (
        <Sequence key={s.trimBefore} from={s.from} durationInFrames={s.durationInFrames}>
          <OffthreadVideo
            src={proxyUrl}
            trimBefore={s.trimBefore}
            trimAfter={s.trimAfter}
            style={{ width: "100%", height: "100%", objectFit: "cover", objectPosition }}
          />
        </Sequence>
      ))}
      {captions && (
        <CaptionsOverlay captions={captions} fontDataUrl={fontDataUrl} durationSec={totalFrames(keep, fps) / fps} />
      )}
    </AbsoluteFill>
  );
}
