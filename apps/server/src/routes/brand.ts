import { copyFile, readdir, readFile, writeFile } from "node:fs/promises";
import { basename, extname, join } from "node:path";
import { BrandSchema, CaptionStyleSchema, loadBrand } from "@pitlane/pipeline";
import { Hono } from "hono";
import { parseDocument } from "yaml";
import { z } from "zod";
import { safeJoin } from "../guard.ts";

const FILE_KINDS = {
  lut: { dir: "luts", ext: [".cube"] },
  music: { dir: "music", ext: [".mp3", ".wav", ".m4a"] },
  font: { dir: "fonts", ext: [".ttf", ".otf", ".woff2"] },
} as const;

const BrandPatch = z
  .object({
    vocabulary: z.array(z.string().trim().min(1)),
    fillers: z.array(z.string().trim().min(1)),
    creativeLut: z.string().nullable(),
    music: z
      .object({ default: z.string().nullable(), gainDb: z.number(), balanceDb: z.number().min(-24).max(24) })
      .partial()
      .strict(),
  })
  .partial()
  .strict();

async function listKind(kit: string, kind: keyof typeof FILE_KINDS): Promise<string[]> {
  const { dir, ext } = FILE_KINDS[kind];
  const names = await readdir(join(kit, dir)).catch(() => [] as string[]);
  return names
    .filter((n) => (ext as readonly string[]).includes(extname(n).toLowerCase()))
    .sort()
    .map((n) => `${dir}/${n}`);
}

/** Brand Kit (RF8): shared by every project, so changes only mark stages stale; nothing runs by itself. */
export function brandRoutes(workspace: string) {
  const app = new Hono();
  const kit = join(workspace, "brand-kit");
  const brandFile = join(kit, "brand.yaml");
  const bad = (error: string) => ({ error }) as const;

  /** A Brand Kit-relative path must stay inside the kit and exist. */
  const inKit = async (rel: string | null | undefined) => rel == null || (await safeJoin(kit, rel)) !== null;

  app.get("/", async (c) => {
    const { brand, captionStyle } = await loadBrand(workspace);
    const files = {
      luts: await listKind(kit, "lut"),
      music: await listKind(kit, "music"),
      fonts: await listKind(kit, "font"),
    };
    return c.json({ brand, captionStyle, files });
  });

  app.patch("/", async (c) => {
    const r = BrandPatch.safeParse(await c.req.json().catch(() => null));
    if (!r.success) return c.json(bad(r.error.message), 400);
    const patch = r.data;
    if (!(await inKit(patch.creativeLut)) || !(await inKit(patch.music?.default)))
      return c.json(bad("el archivo no está en el Brand Kit"), 400);

    // Edit the YAML document in place so the comments that explain each field survive.
    const doc = parseDocument(await readFile(brandFile, "utf8"));
    for (const [k, v] of Object.entries(patch)) {
      if (k === "music") for (const [mk, mv] of Object.entries(v as object)) doc.setIn(["music", mk], mv);
      else doc.set(k, v);
    }
    const next = BrandSchema.safeParse(doc.toJS());
    if (!next.success) return c.json(bad(next.error.message), 400);
    await writeFile(brandFile, doc.toString());
    return c.json({ brand: next.data });
  });

  app.patch("/caption-style", async (c) => {
    const r = CaptionStyleSchema.partial()
      .strict()
      .safeParse(await c.req.json().catch(() => null));
    if (!r.success) return c.json(bad(r.error.message), 400);
    if (r.data.fontFile && !(await inKit(r.data.fontFile)))
      return c.json(bad("la fuente no está en el Brand Kit"), 400);
    const { brand, captionStyle } = await loadBrand(workspace);
    const next = { ...captionStyle, ...r.data };
    await writeFile(join(kit, "caption-styles", `${brand.captionStyle}.json`), `${JSON.stringify(next, null, 2)}\n`);
    return c.json({ captionStyle: next });
  });

  app.post("/files", async (c) => {
    const r = z
      .object({ kind: z.enum(["lut", "music", "font"]), path: z.string().min(1) })
      .safeParse(await c.req.json().catch(() => null));
    if (!r.success) return c.json(bad(r.error.message), 400);
    const { dir, ext } = FILE_KINDS[r.data.kind];
    if (!(ext as readonly string[]).includes(extname(r.data.path).toLowerCase()))
      return c.json(bad(`tipo de archivo no válido; se aceptan ${ext.join(", ")}`), 400);
    const name = basename(r.data.path);
    try {
      await copyFile(r.data.path, join(kit, dir, name));
    } catch (e) {
      return c.json(bad(`no pude copiar el archivo: ${(e as Error).message}`), 400);
    }
    return c.json({ file: `${dir}/${name}` }, 201);
  });

  return app;
}
