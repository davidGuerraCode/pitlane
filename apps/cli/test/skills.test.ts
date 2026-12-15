import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { STAGE_NAMES } from "@pitlane/pipeline";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const SKILLS = resolve(import.meta.dirname, "../../../skills");
const COMMANDS = [
  "init",
  "new",
  "import",
  "run",
  "set",
  "status",
  "approve",
  "render",
  "clips",
  "historia",
  "open",
  "ui",
];
const EXPECTED = [
  "audio",
  "captions",
  "color",
  "copy",
  "cut-silences",
  "edits",
  "highlights",
  "idea",
  "ingest",
  "reframe",
  "render",
  "story",
  "transcribe",
];

describe("agent skills", () => {
  it("has one SKILL.md per stage plus edits", () => {
    expect(readdirSync(SKILLS).sort()).toEqual(EXPECTED);
  });

  for (const name of EXPECTED) {
    describe(name, () => {
      const text = readFileSync(join(SKILLS, name, "SKILL.md"), "utf8");
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);

      it("has frontmatter with matching name and a description", () => {
        expect(fm).not.toBeNull();
        const meta = parse(fm![1]!) as { name: string; description: string };
        expect(meta.name).toBe(name);
        expect(meta.description.length).toBeGreaterThan(40);
      });

      it("only references real CLI commands and stages", () => {
        for (const m of text.matchAll(/pitlane (\w[\w-]*)/g)) expect(COMMANDS).toContain(m[1]);
        for (const m of text.matchAll(/--(?:only|from) ([\w-]+)/g)) expect(STAGE_NAMES).toContain(m[1]);
      });
    });
  }
});
