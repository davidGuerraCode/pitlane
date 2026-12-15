import { realpath } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";
import type { MiddlewareHandler } from "hono";

export const PORT = 4310;
const HOSTS = new Set([`127.0.0.1:${PORT}`, `localhost:${PORT}`]);
const ORIGINS = new Set([`http://127.0.0.1:${PORT}`, `http://localhost:${PORT}`, "http://localhost:5173"]);

/**
 * The API controls local files and spawns the agent, so only this app may call it: a foreign Host means DNS
 * rebinding, a foreign Origin on a write means another website in the user's browser.
 */
export const localOnly: MiddlewareHandler = async (c, next) => {
  if (!HOSTS.has(new URL(c.req.url).host)) return c.text("forbidden host", 403);
  const origin = c.req.header("origin");
  if (c.req.method !== "GET" && c.req.method !== "HEAD" && origin !== undefined && !ORIGINS.has(origin)) {
    return c.text("forbidden origin", 403);
  }
  await next();
  // No other site may frame the app (clickjacking on Aprobar / Deshacer / Render).
  c.res.headers.set("x-frame-options", "DENY");
  if (!c.res.headers.has("content-security-policy"))
    c.res.headers.set("content-security-policy", "frame-ancestors 'none'");
};

/** `rel` resolved inside `root` with symlinks followed, or null when it escapes `root` or does not exist. */
export async function safeJoin(root: string, rel: string): Promise<string | null> {
  try {
    const base = await realpath(root);
    const target = await realpath(resolve(base, rel));
    const r = relative(base, target);
    return r === "" || r.startsWith("..") || isAbsolute(r) ? null : target;
  } catch {
    return null;
  }
}
