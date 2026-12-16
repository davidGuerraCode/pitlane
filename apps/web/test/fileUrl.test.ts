import { describe, expect, it } from "vitest";
import { fileUrl } from "../src/api.ts";

describe("fileUrl", () => {
  it("serves a project's own file", () => {
    expect(fileUrl("p1", "/ws/projects/p1/04_review/v 1.mp4")).toBe("/files/p1/04_review/v%201.mp4");
  });

  it("serves a clip's proxy from its parent project, where it lives", () => {
    // A clip reuses the parent's proxy; asking the clip's folder for it 404s and the preview stays black.
    expect(fileUrl("p1-clip-2", "/ws/projects/p1/02_work/proxy.mp4")).toBe("/files/p1/02_work/proxy.mp4");
  });
});
