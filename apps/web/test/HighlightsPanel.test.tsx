import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const pick = (n: number, hook = `Gancho ${n}`) => ({
  candidateId: `c${n}`,
  start: n * 100,
  end: n * 100 + 30,
  hook,
  title: `Momento ${n}`,
});
const candidates = {
  candidates: [1, 2, 3].map((n) => ({ id: `c${n}`, start: n * 100, end: n * 100 + 30, score: 0.5, reasons: [] })),
};
const api = vi.hoisted(() => ({
  getHighlights: vi.fn(),
  putHighlights: vi.fn(),
  createClips: vi.fn(),
}));
vi.mock("../src/api.ts", async (orig) => ({ ...(await orig<typeof import("../src/api.ts")>()), ...api }));
const { HighlightsPanel } = await import("../src/components/HighlightsPanel.tsx");

function load(picks: ReturnType<typeof pick>[]) {
  api.getHighlights.mockResolvedValue({ candidates, highlights: { picks, approved: false } });
  api.putHighlights.mockImplementation((_id: string, h: unknown) => Promise.resolve(h));
  api.createClips.mockResolvedValue({ created: ["p-clip-1", "p-clip-2", "p-clip-3"], existing: [] });
  const view = render(
    <HighlightsPanel id="p" durationSec={600} waveformUrl="/w.png" agent={{ tick: 0, message: null }} />,
  );
  rerenderWith = (agent) =>
    view.rerender(<HighlightsPanel id="p" durationSec={600} waveformUrl="/w.png" agent={agent} />);
}
let rerenderWith: (agent: { tick: number; message: string | null }) => void;

describe("HighlightsPanel", () => {
  it("creates clips only after the moments are approved, then links to each clip", async () => {
    load([pick(1), pick(2), pick(3)]);
    const create = await screen.findByRole("button", { name: "Crear clips" });
    expect((create as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Aprobar momentos" }));
    await waitFor(() => expect((create as HTMLButtonElement).disabled).toBe(false));
    expect(api.putHighlights.mock.calls.at(-1)![1]).toMatchObject({ approved: true });
    fireEvent.click(create);
    expect(await screen.findAllByRole("link", { name: /p-clip-/ })).toHaveLength(3);
    expect(api.createClips).toHaveBeenCalledTimes(1);
  });

  it("blocks approval while a hook is longer than 90 characters", async () => {
    load([pick(1), pick(2, "x".repeat(91))]);
    const approve = await screen.findByRole("button", { name: "Aprobar momentos" });
    expect(screen.getByText("91/90").classList.contains("text-error")).toBe(true);
    expect((approve as HTMLButtonElement).disabled).toBe(true);
  });
});

describe("HighlightsPanel unsaved edits", () => {
  it("keeps a hook being typed when an unrelated agent task finishes", async () => {
    load([pick(1), pick(2)]);
    const hook = (await screen.findAllByRole("textbox"))[0] as HTMLInputElement;
    fireEvent.change(hook, { target: { value: "Mi gancho nuevo" } });
    // A chat reply (or copy task) lands: the panel must not reload over the draft.
    rerenderWith({ tick: 1, message: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(((await screen.findAllByRole("textbox"))[0] as HTMLInputElement).value).toBe("Mi gancho nuevo");
  });
});
