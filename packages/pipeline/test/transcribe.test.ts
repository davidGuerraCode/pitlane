import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { makeContext } from "../src/runner.ts";
import { transcribeArgs } from "../src/stages/transcribe.ts";
import { emptyProject } from "./helpers/fixture.ts";

process.env.PITLANE_WHISPER_MODEL ??= "mlx-community/whisper-base-mlx";

describe("transcribeArgs", () => {
  it("passes brand vocabulary as --prompt and the model from env", async () => {
    const { root, dir } = await emptyProject();
    const brandFile = join(root, "brand-kit", "brand.yaml");
    await writeFile(
      brandFile,
      (await readFile(brandFile, "utf8")).replace("vocabulary: []", "vocabulary: [Tracer 9, Navacerrada]"),
    );
    const ctx = await makeContext(dir, "transcribe");
    const args = transcribeArgs(ctx, "/w/audio.wav", "/w/transcript.json");
    expect(args).toContain("--prompt");
    expect(args[args.indexOf("--prompt") + 1]).toBe("Vocabulario: Tracer 9, Navacerrada.");
    expect(args[args.indexOf("--model") + 1]).toBe("mlx-community/whisper-base-mlx");
    expect(args[args.indexOf("--language") + 1]).toBe("es");
  });

  it("omits --prompt when vocabulary is empty", async () => {
    const { dir } = await emptyProject();
    const ctx = await makeContext(dir, "transcribe");
    expect(transcribeArgs(ctx, "/a.wav", "/t.json")).not.toContain("--prompt");
  });
});
