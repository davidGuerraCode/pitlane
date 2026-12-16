import { access } from "node:fs/promises";
import { join } from "node:path";
import { run } from "../exec.ts";
import { readJson, writeJson } from "../io.ts";
import type { Stage, StageContext } from "../runner.ts";
import { type Brand, type Grade, GradeSchema, type Media } from "../schemas.ts";
import { loadMedia, mediaFile } from "./ingest.ts";

export const gradeFile = (ctx: StageContext) => join(ctx.paths.work, "grade.json");
export const loadGrade = (ctx: StageContext) => readJson(gradeFile(ctx), GradeSchema);

/**
 * Escape a path for a single-quoted filter option value. A filtergraph is parsed twice (graph, then filter
 * options), so a quote is closed, emitted as `\\\'` (survives both levels) and reopened.
 */
export function filterPath(p: string): string {
  return p.replace(/\\/g, "\\\\\\\\").replace(/'/g, "'\\\\\\''");
}

/** Technical (log → Rec.709) LUT first, then the brand's creative LUT. "" when neither applies. */
export function lutFilter(grade: Grade): string {
  return [grade.technicalLut, grade.creativeLut]
    .filter((l): l is string => l !== null)
    .map((l) => `lut3d=file='${filterPath(l)}':interp=tetrahedral`)
    .join(",");
}

/** HDR transfers: footage in these is HLG/PQ video, never log, even from a camera that can shoot log. */
const HDR_TRANSFERS = ["arib-std-b67", "smpte2084"];

/**
 * Log footage is ≥10-bit and not HDR-tagged. An 8-bit file from a log camera is a graded export, and a HLG/PQ file is
 * the camera's HDR mode: neither must get the log LUT.
 */
export function gradeFor(
  media: Media,
  brand: Pick<Brand, "cameras" | "creativeLut">,
  resolve: (p: string) => string,
): { grade: Grade; warning: string | null } {
  const rule = brand.cameras.find((c) => c.id === media.camera);
  const hdr = HDR_TRANSFERS.includes(media.transfer ?? "");
  const isLog = media.bitDepth >= 10 && !hdr;
  return {
    grade: {
      camera: media.camera,
      technicalLut: rule && isLog ? resolve(rule.technicalLut) : null,
      creativeLut: brand.creativeLut ? resolve(brand.creativeLut) : null,
    },
    warning: !rule
      ? null
      : hdr
        ? `${media.camera}: el video es HDR (${media.transfer}), no log; no se aplica el LUT log`
        : !isLog
          ? `${media.camera}: el video es de ${media.bitDepth} bits, parece ya graduado; no se aplica el LUT log`
          : null,
  };
}

async function planGrade(ctx: StageContext): Promise<Grade> {
  return gradeFor(await loadMedia(ctx), ctx.brand.brand, ctx.brand.resolve).grade;
}

export const colorStage: Stage = {
  name: "color",
  version: 2,
  async skip(ctx) {
    const { grade, warning } = gradeFor(await loadMedia(ctx), ctx.brand.brand, ctx.brand.resolve);
    if (warning) ctx.warn(warning);
    return grade.technicalLut === null && grade.creativeLut === null ? "sin LUT que aplicar" : null;
  },
  async inputs(ctx) {
    const grade = await planGrade(ctx);
    const luts = [grade.technicalLut, grade.creativeLut].filter((l): l is string => l !== null);
    return [{ file: mediaFile(ctx) }, JSON.stringify(grade), ...luts.map((file) => ({ file }))];
  },
  async run(ctx) {
    const grade = await planGrade(ctx);
    for (const lut of [grade.technicalLut, grade.creativeLut]) {
      if (lut === null) continue;
      try {
        await access(lut);
      } catch {
        throw new Error(`color: LUT not found: ${lut}`);
      }
    }
    const media = await loadMedia(ctx);
    const compare = join(ctx.paths.work, "grade-compare.jpg");
    const lut = lutFilter(grade) || "null";
    const graph = `[0:v]scale=1080:-2,split[a][b];[b]${lut}[g];[a]crop=iw/2:ih:0:0[l];[g]crop=iw/2:ih:iw/2:0[r];[l][r]hstack`;
    await run(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-y",
        "-i",
        media.thumbnail,
        "-filter_complex",
        graph,
        "-frames:v",
        "1",
        "-q:v",
        "3",
        compare,
      ],
      {
        log: ctx.log,
      },
    );
    await writeJson(gradeFile(ctx), GradeSchema, grade);
    return [gradeFile(ctx), compare];
  },
};
