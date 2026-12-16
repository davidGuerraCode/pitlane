import { createTikTokStyleCaptions, type TikTokPage } from "@remotion/captions";
import { useEffect, useMemo, useState } from "react";
import {
  AbsoluteFill,
  cancelRender,
  continueRender,
  delayRender,
  Sequence,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import type { Captions } from "../../pipeline/src/schemas.ts";

export type OverlayProps = {
  captions: Captions;
  /** data: URL of the brand font, or null to use the system font family. */
  fontDataUrl: string | null;
  durationSec: number;
};

const FONT_ALIAS = "PitlaneCaption";

function Page({ page, captions, highlighted }: { page: TikTokPage; captions: Captions; highlighted: Set<number> }) {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const nowMs = page.startMs + (frame / fps) * 1000;
  const s = captions.style;
  return (
    <AbsoluteFill style={{ justifyContent: "flex-end", alignItems: "center" }}>
      <div
        style={{
          marginBottom: s.bottomOffset,
          maxWidth: "86%",
          textAlign: "center",
          fontFamily: `${FONT_ALIAS}, "${s.fontFamily}", sans-serif`,
          fontSize: s.fontSize,
          fontWeight: 800,
          lineHeight: 1.1,
          whiteSpace: "pre-wrap",
          WebkitTextStroke: `${s.strokeWidth}px ${s.strokeColor}`,
          paintOrder: "stroke",
        }}
      >
        {page.tokens.map((t) => {
          const active = t.fromMs <= nowMs && nowMs < t.toMs;
          const hl = active || highlighted.has(t.fromMs);
          return (
            <span key={t.fromMs} style={{ color: hl ? s.highlightColor : s.color }}>
              {t.text}
            </span>
          );
        })}
      </div>
    </AbsoluteFill>
  );
}

/** Block frame capture until the brand font is registered, so no frame uses the fallback font. */
export function useBrandFont(fontDataUrl: string | null): void {
  const [handle] = useState(() => delayRender("brand font"));
  useEffect(() => {
    if (!fontDataUrl) {
      continueRender(handle);
      return;
    }
    new FontFace(FONT_ALIAS, `url(${fontDataUrl})`)
      .load()
      .then((face) => {
        document.fonts.add(face);
        continueRender(handle);
      })
      .catch((e: unknown) => cancelRender(e instanceof Error ? e : new Error(String(e))));
  }, [fontDataUrl, handle]);
}

export function CaptionsOverlay({ captions, fontDataUrl }: OverlayProps) {
  const { fps } = useVideoConfig();
  useBrandFont(fontDataUrl);
  const pages = useMemo(
    () =>
      createTikTokStyleCaptions({
        captions: captions.captions.map(({ highlight: _h, ...c }) => c),
        combineTokensWithinMilliseconds: captions.style.combineWithinMs,
      }).pages,
    [captions],
  );
  const highlighted = useMemo(
    () => new Set(captions.captions.filter((c) => c.highlight).map((c) => c.startMs)),
    [captions],
  );
  return (
    <AbsoluteFill style={{ backgroundColor: "transparent" }}>
      {pages.map((page, i) => {
        const from = Math.round((page.startMs / 1000) * fps);
        const next = pages[i + 1];
        const endMs = next ? next.startMs : page.startMs + page.durationMs;
        const frames = Math.max(1, Math.round((endMs / 1000) * fps) - from);
        return (
          <Sequence key={page.startMs} from={from} durationInFrames={frames}>
            <Page page={page} captions={captions} highlighted={highlighted} />
          </Sequence>
        );
      })}
    </AbsoluteFill>
  );
}
