import { describe, expect, it } from "vitest";
import type { Story } from "../src/schemas.ts";
import { storyMarkdown, validateStory } from "../src/story.ts";

const beat = (role: Story["beats"][number]["role"], start: number, end: number, narration: string | null = null) => ({
  role,
  start,
  end,
  onScreenText: `${role} texto`,
  narration,
});
const story = (beats: Story["beats"]): Story => ({
  title: "La subida",
  logline: "Del valle al puerto",
  beats,
  approved: false,
});
const whole = [{ start: 0, end: 600 }];
const valid = story([
  beat("gancho", 10, 14),
  beat("inicio", 60, 70),
  beat("climax", 300, 315),
  beat("cierre", 500, 510),
]);

describe("validateStory", () => {
  it("accepts a story in video order inside the footage", () => {
    expect(validateStory(valid, whole)).toBeNull();
  });

  it("refuses beats out of order (the reel plays in video order)", () => {
    const s = story([beat("gancho", 300, 310), beat("inicio", 60, 70), beat("cierre", 500, 510)]);
    expect(validateStory(s, whole)).toMatch("los momentos deben ir en el orden del video");
  });

  it("refuses overlapping beats", () => {
    const s = story([beat("gancho", 10, 20), beat("inicio", 15, 30), beat("cierre", 500, 510)]);
    expect(validateStory(s, whole)).not.toBeNull();
  });

  it("refuses a story longer than a reel", () => {
    const s = story([beat("gancho", 0, 30), beat("inicio", 100, 140), beat("cierre", 200, 225)]);
    expect(validateStory(s, whole)).toMatch("la historia dura más de 90 s");
  });

  it("refuses a beat outside a clip's own footage", () => {
    const clip = [
      { start: 50, end: 80 },
      { start: 290, end: 320 },
    ];
    expect(validateStory(valid, clip)).toMatch(/fuera del video/);
  });

  it("needs the hook first", () => {
    const s = story([beat("inicio", 10, 14), beat("gancho", 60, 70), beat("cierre", 500, 510)]);
    expect(validateStory(s, whole)).toMatch(/gancho/);
  });
});

describe("storyMarkdown", () => {
  it("lists the beats in order with their on-screen text and voice-over", () => {
    const md = storyMarkdown(
      story([beat("gancho", 10, 14), beat("inicio", 60, 70, "Salimos con frío"), beat("cierre", 500, 510)]),
    );
    expect(md).toMatch(/^# La subida\n\nDel valle al puerto/);
    expect(md.match(/^## /gm)).toHaveLength(3);
    expect(md.indexOf("## 1. Gancho")).toBeLessThan(md.indexOf("## 2. Inicio"));
    expect(md).toContain("Salimos con frío");
  });
});
