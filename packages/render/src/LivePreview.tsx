import { AbsoluteFill, OffthreadVideo, Sequence } from "remotion";
import type { Captions, Range } from "../../pipeline/src/schemas.ts";
import { CaptionsOverlay } from "./CaptionsOverlay.tsx";

export type LivePreviewProps = {
  proxyUrl: string;
  keep: Range[];
  fps: number;
  captions: Captions | null;
  fontDataUrl: string | null;
};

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
export function LivePreview({ proxyUrl, keep, fps, captions, fontDataUrl }: LivePreviewProps) {
  return (
    <AbsoluteFill style={{ backgroundColor: "black" }}>
      {sequencesFor(keep, fps).map((s) => (
        <Sequence key={s.trimBefore} from={s.from} durationInFrames={s.durationInFrames}>
          <OffthreadVideo
            src={proxyUrl}
            trimBefore={s.trimBefore}
            trimAfter={s.trimAfter}
            style={{ width: "100%", height: "100%", objectFit: "cover" }}
          />
        </Sequence>
      ))}
      {captions && (
        <CaptionsOverlay captions={captions} fontDataUrl={fontDataUrl} durationSec={totalFrames(keep, fps) / fps} />
      )}
    </AbsoluteFill>
  );
}
