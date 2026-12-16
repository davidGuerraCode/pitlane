import { AbsoluteFill, Img } from "remotion";
import type { Captions } from "../../pipeline/src/schemas.ts";
import { useBrandFont } from "./CaptionsOverlay.tsx";

export type ThumbnailProps = {
  /** data: URL of the graded, cropped hook frame (1080×1920). */
  frame: string;
  title: string;
  style: Captions["style"];
  fontDataUrl: string | null;
};

const TEXT_WIDTH = 1080 * 0.86;
/** Average glyph width of a bold sans as a share of the font size; 0.9 leaves room for word wrapping. */
const GLYPH = 0.55;

/** Font size that keeps the whole title within three lines: 1.4× the caption size, smaller for long titles. */
export function titleFontSize(title: string, captionSize: number): number {
  const fit = (TEXT_WIDTH * 3 * 0.9) / (Math.max(1, title.length) * GLYPH);
  return Math.floor(Math.min(Math.round(captionSize * 1.4), fit));
}

/** Cover image: the hook frame with the title in the brand caption style, upper third, at most 3 lines. */
export function Thumbnail({ frame, title, style, fontDataUrl }: ThumbnailProps) {
  useBrandFont(fontDataUrl);
  const fontSize = titleFontSize(title, style.fontSize);
  return (
    <AbsoluteFill>
      <Img src={frame} style={{ width: "100%", height: "100%" }} />
      <AbsoluteFill style={{ justifyContent: "flex-start", alignItems: "center", paddingTop: 280 }}>
        <div
          style={{
            maxWidth: "86%",
            textAlign: "center",
            fontFamily: `PitlaneCaption, "${style.fontFamily}", sans-serif`,
            fontSize,
            fontWeight: 800,
            lineHeight: 1.1,
            color: style.color,
            WebkitTextStroke: `${Math.max(2, Math.round((style.strokeWidth * fontSize) / style.fontSize))}px ${style.strokeColor}`,
            paintOrder: "stroke",
            display: "-webkit-box",
            WebkitLineClamp: 3,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {title}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
