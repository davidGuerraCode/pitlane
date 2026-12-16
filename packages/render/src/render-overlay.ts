import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { bundle } from "@remotion/bundler";
import { renderMedia, renderStill, selectComposition } from "@remotion/renderer";
import type { Captions } from "../../pipeline/src/schemas.ts";
import type { OverlayProps } from "./CaptionsOverlay.tsx";
import type { ThumbnailProps } from "./Thumbnail.tsx";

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

/** Cover jpg: the hook frame (PNG file) with the title in the brand caption style. */
export async function renderThumbnail(opts: {
  framePng: string;
  title: string;
  style: Captions["style"];
  fontPath?: string;
  out: string;
}): Promise<void> {
  const url = await serveUrl();
  const inputProps: ThumbnailProps = {
    frame: `data:image/png;base64,${(await readFile(opts.framePng)).toString("base64")}`,
    title: opts.title,
    style: opts.style,
    fontDataUrl: await fontDataUrl(opts.fontPath ?? ""),
  };
  const composition = await selectComposition({ serveUrl: url, id: "Thumbnail", inputProps });
  await renderStill({
    serveUrl: url,
    composition,
    inputProps,
    output: opts.out,
    imageFormat: "jpeg",
    jpegQuality: 90,
    logLevel: "error",
  });
}
