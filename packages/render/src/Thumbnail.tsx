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

/** Cover image: the hook frame with the title in the brand caption style, upper third, at most 3 lines. */
export function Thumbnail({ frame, title, style, fontDataUrl }: ThumbnailProps) {
  useBrandFont(fontDataUrl);
  const fontSize = Math.round(style.fontSize * 1.4);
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
            WebkitTextStroke: `${Math.round(style.strokeWidth * 1.4)}px ${style.strokeColor}`,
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
