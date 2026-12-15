import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { extname } from "node:path";
import { Readable } from "node:stream";
import { Hono } from "hono";
import { safeJoin } from "../guard.ts";
import { projectDirOf } from "../projects.ts";

const TYPES: Record<string, string> = {
  ".mp4": "video/mp4",
  ".mov": "video/quicktime",
  ".json": "application/json",
  ".jpg": "image/jpeg",
  ".png": "image/png",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
};

/** Serve `file` with HTTP Range support (video seeking). */
export async function sendFile(file: string, range: string | undefined): Promise<Response> {
  const { size } = await stat(file);
  const type = TYPES[extname(file).toLowerCase()] ?? "application/octet-stream";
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
      },
    });
  }
  const body = Readable.toWeb(createReadStream(file)) as ReadableStream;
  return new Response(body, {
    headers: { "content-type": type, "content-length": String(size), "accept-ranges": "bytes" },
  });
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
