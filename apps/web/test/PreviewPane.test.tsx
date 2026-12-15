import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ProjectView } from "../src/api.ts";

const api = vi.hoisted(() => ({ approve: vi.fn().mockResolvedValue({ approved: true }) }));
vi.mock("../src/api.ts", async (orig) => ({ ...(await orig<typeof import("../src/api.ts")>()), approve: api.approve }));
const { PreviewPane } = await import("../src/components/PreviewPane.tsx");

const project = {
  id: "p",
  media: null,
  cuts: null,
  captions: null,
  state: {
    review: { version: 2, file: "/w/projects/p/04_review/v2.mp4", inputHash: "h", approved: false, snapshot: null },
  },
} as unknown as ProjectView;

describe("PreviewPane", () => {
  it("reloads the project after Aprobar so Render final appears", async () => {
    // The approve route sends no live event; without a refresh the button looked dead.
    const onChanged = vi.fn();
    render(<PreviewPane id="p" project={project} onChanged={onChanged} />);
    fireEvent.click(screen.getByRole("tab", { name: "Preview v2" }));
    fireEvent.click(screen.getByRole("button", { name: "Aprobar" }));
    expect(api.approve).toHaveBeenCalledWith("p");
    await waitFor(() => expect(onChanged).toHaveBeenCalledTimes(1));
  });
});
