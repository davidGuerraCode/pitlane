import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, selectComposition } from "@remotion/renderer";
import type { Captions } from "../../pipeline/src/schemas.ts";
import type { OverlayProps } from "./CaptionsOverlay.tsx";

const COMPOSITION_ID = "CaptionsOverlay";
let bundled: Promise<string> | null = null;

function serveUrl(): Promise<string> {
  bundled ??= bundle({ entryPoint: join(import.meta.dirname, "index.ts") });
  return bundled;
}

async function fontDataUrl(fontFile: string): Promise<string | null> {
  if (!fontFile) return null;
  const mime =
    { ".otf": "font/otf", ".woff": "font/woff", ".woff2": "font/woff2" }[extname(fontFile).toLowerCase()] ?? "font/ttf";
  return `data:${mime};base64,${(await readFile(fontFile)).toString("base64")}`;
}

/** Render only the caption layer as transparent ProRes 4444, to be overlaid by ffmpeg. */
export async function renderOverlay(opts: {
  captions: Captions;
  durationSec: number;
  width: number;
  height: number;
  fps: number;
  out: string;
  /** Absolute path of the brand font file; "" uses the system font family. */
  fontPath?: string;
}): Promise<void> {
  const url = await serveUrl();
  const inputProps: OverlayProps = {
    captions: opts.captions,
    fontDataUrl: await fontDataUrl(opts.fontPath ?? ""),
    durationSec: opts.durationSec,
  };
  const comp = await selectComposition({ serveUrl: url, id: COMPOSITION_ID, inputProps });
  await renderMedia({
    serveUrl: url,
    composition: {
      ...comp,
      width: opts.width,
      height: opts.height,
      fps: opts.fps,
      durationInFrames: Math.max(1, Math.round(opts.durationSec * opts.fps)),
    },
    inputProps,
    codec: "prores",
    proResProfile: "4444",
    pixelFormat: "yuva444p10le",
    imageFormat: "png",
    outputLocation: opts.out,
    logLevel: "error",
  });
}
