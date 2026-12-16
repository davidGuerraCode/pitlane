import { describe, expect, it } from "vitest";
import { titleFontSize } from "../src/Thumbnail.tsx";

// Real run: a 46-character YouTube title was cut to "Rodada en moto: 15 segundos sin…" on the cover.
const WIDTH = 1080 * 0.86;
const fits = (title: string, size: number) => title.length * size * 0.55 <= WIDTH * 3 * 0.9;

describe("titleFontSize", () => {
  it("keeps short titles big", () => {
    expect(titleFontSize("Motor a fondo", 84)).toBe(118);
  });

  it("shrinks a long title until it fits in three lines", () => {
    const title = "Rodada en moto: 15 segundos sin levantar el gas";
    expect(fits(title, titleFontSize(title, 84))).toBe(true);
    const longest = "x".repeat(100);
    expect(fits(longest, titleFontSize(longest, 84))).toBe(true);
  });
});
