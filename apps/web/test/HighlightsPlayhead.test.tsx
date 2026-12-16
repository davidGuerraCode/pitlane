import { fireEvent, render, screen } from "@testing-library/react";
import { act } from "react";
import { describe, expect, it, vi } from "vitest";
import { playhead } from "../src/playhead.ts";

const pick = (n: number, start: number) => ({ candidateId: `c${n}`, start, end: start + 30, hook: "h", title: "t" });
const api = vi.hoisted(() => ({ getHighlights: vi.fn() }));
vi.mock("../src/api.ts", async (orig) => ({ ...(await orig<typeof import("../src/api.ts")>()), ...api }));
const { HighlightsPanel } = await import("../src/components/HighlightsPanel.tsx");

describe("HighlightsPanel and the preview", () => {
  it("marks the moment the preview is playing and seeks the preview to a moment", async () => {
    api.getHighlights.mockResolvedValue({
      candidates: null,
      highlights: { picks: [pick(1, 14), pick(2, 67)], approved: false },
    });
    const seek = vi.fn();
    const stop = playhead.onSeek(seek);
    render(<HighlightsPanel id="p" durationSec={98} waveformUrl="/w.png" agent={{ tick: 0, message: null }} />);
    const second = await screen.findByRole("button", { name: "1:07–1:37 (30 s)" });
    act(() => playhead.set(80));
    expect(second.closest("li")!.getAttribute("aria-current")).toBe("true");
    expect(
      screen.getByRole("button", { name: "0:14–0:44 (30 s)" }).closest("li")!.getAttribute("aria-current"),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "0:14–0:44 (30 s)" }));
    expect(seek).toHaveBeenCalledWith(14);
    stop();
  });
});
