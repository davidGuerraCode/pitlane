import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { parse } from "yaml";
import { type Brand, BrandSchema, type CaptionStyle, CaptionStyleSchema } from "./schemas.ts";

export interface LoadedBrand {
  brand: Brand;
  captionStyle: CaptionStyle;
  /** Resolve a path relative to brand-kit/. */
  resolve(rel: string): string;
}

export async function loadBrand(workspaceRoot: string): Promise<LoadedBrand> {
  const kit = join(workspaceRoot, "brand-kit");
  const brandFile = join(kit, "brand.yaml");
  const parsed = BrandSchema.safeParse(parse(await readFile(brandFile, "utf8")));
  if (!parsed.success) throw new Error(`invalid ${brandFile}: ${parsed.error.message}`);
  const brand = parsed.data;

  const styleFile = join(kit, "caption-styles", `${brand.captionStyle}.json`);
  const style = CaptionStyleSchema.safeParse(JSON.parse(await readFile(styleFile, "utf8")));
  if (!style.success) throw new Error(`invalid ${styleFile}: ${style.error.message}`);

  return { brand, captionStyle: style.data, resolve: (rel) => join(kit, rel) };
}
