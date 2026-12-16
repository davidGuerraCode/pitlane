import { createReadStream } from "node:fs";
import { rename, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { safeJoin } from "../guard.ts";
import { projectDirOf } from "../projects.ts";

/** Types a project file may be served as: media and data only, never anything a browser would run. */
const MEDIA_TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};
/** Project files are user/agent content: no sniffing, and sandboxed if a browser opens one directly. */
const UNTRUSTED_HEADERS = {
  "x-content-type-options": "nosniff",
  "content-security-policy": "sandbox; default-src 'none'; frame-ancestors 'none'",
};

/** The built web app, which is ours. */
const WEB_TYPES: Record<string, string> = {
  ...MEDIA_TYPES,
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
};

/** Serve `file` with HTTP Range support (video seeking). */
/** The UI accent (Night Session teal). */
const WAVE_COLOR = "#2dd4bf";

export async function sendFile(
  file: string,
  range: string | undefined,
  types: Record<string, string> = MEDIA_TYPES,
  extra: Record<string, string> = UNTRUSTED_HEADERS,
): Promise<Response> {
  const { size } = await stat(file);
  const type = types[extname(file).toLowerCase()] ?? "application/octet-stream";
  const m = range ? /^bytes=(\d*)-(\d*)$/.exec(range) : null;
  if (m && (m[1] || m[2])) {
    const start = m[1] ? Number(m[1]) : size - Number(m[2]);
    const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start > end || start >= size)
      return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    const body = Readable.toWeb(createReadStream(file, { start, end })) as ReadableStream;
    return new Response(body, {
      status: 206,
      headers: {
        "content-type": type,
        "content-length": String(end - start + 1),
        "content-range": `bytes ${start}-${end}/${size}`,
        "accept-ranges": "bytes",
        ...extra,
      },
    });
  }
  const body = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(body, {
    headers: { "content-type": type, "content-length": String(size), "accept-ranges": "bytes", ...extra },
  });
}

export type Exec = (cmd: string, args: string[]) => Promise<unknown>;

const mtime = (f: string) =>
  stat(f).then(
    (s) => s.mtimeMs,
    () => null,
  );

/** `GET /api/projects/:id/waveform.png`: drawn once from the ingest audio, then served from 02_work. */
export function waveformRoutes(workspace: string, exec: Exec) {
  const app = new Hono();
  const drawing = new Map<string, Promise<unknown>>();
  app.get("/:id/waveform.png", async (c) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    if (!dir) return c.text("not found", 404);
    const wav = join(dir, "02_work", "audio.wav");
    // Named by colour: a theme change redraws instead of serving the old cached picture.
    const png = join(dir, "02_work", `waveform-${WAVE_COLOR.slice(1)}.png`);
    const wavTime = await mtime(wav);
    const pngTime = await mtime(png);
    if (pngTime === null || (wavTime !== null && wavTime > pngTime)) {
      if (wavTime === null) return c.text("not found", 404);
      let job = drawing.get(png);
      if (!job) {
        const tmp = `${png}.tmp.png`;
        job = exec("ffmpeg", [
          "-y",
          "-v",
          "error",
          "-i",
          wav,
          "-filter_complex",
          `showwavespic=s=1600x160:colors=${WAVE_COLOR}`,
          "-frames:v",
          "1",
          tmp,
        ])
          .then(() => rename(tmp, png))
          .finally(() => drawing.delete(png));
        drawing.set(png, job);
      }
      await job;
    }
    return sendFile(png, undefined);
  });
  return app;
}

/** The built SPA: real files from `dist`, anything else gets index.html (client-side routes). */
export function webRoutes(dist: string) {
  const app = new Hono();
  app.get("*", async (c) => {
    const path = new URL(c.req.url).pathname;
    if (path.startsWith("/api/") || path.startsWith("/files/")) return c.notFound();
    const file = await safeJoin(dist, decodeURIComponent(path).replace(/^\/+/, ""));
    const isFile = file
      ? await stat(file).then(
          (s) => s.isFile(),
          () => false,
        )
      : false;
    return sendFile(isFile && file ? file : join(dist, "index.html"), undefined, WEB_TYPES, {});
  });
  return app;
}

export function fileRoutes(workspace: string) {
  const app = new Hono();
  app.get("/:id/*", async (c) => {
    const dir = await projectDirOf(workspace, c.req.param("id"));
    const prefix = `/files/${c.req.param("id")}/`;
    const path = new URL(c.req.url).pathname;
    const rel = decodeURIComponent(path.slice(path.indexOf(prefix) + prefix.length));
    const file = dir ? await safeJoin(dir, rel) : null;
    if (!file || !(await stat(file)).isFile()) return c.text("not found", 404);
    return sendFile(file, c.req.header("range"));
  });
  return app;
}
