import type { Edits } from "@pitlane/pipeline";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReframeControl } from "../src/components/ReframeControl.tsx";

const edits = (removed: Edits["removed"]): Edits => ({
  removed,
  restored: [],
  captionText: [],
  reframe: { offsetX: 0 },
  storyRanges: null,
});

afterEach(() => vi.useRealTimers());

describe("ReframeControl", () => {
  it("saves the last slider value once, on top of edits that changed meanwhile", async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue({});
    const onPreview = vi.fn();
    const { rerender } = render(<ReframeControl mode="face" edits={edits([])} save={save} onPreview={onPreview} />);
    const slider = screen.getByRole("slider", { name: "Encuadre" });
    fireEvent.change(slider, { target: { value: "10" } });
    fireEvent.change(slider, { target: { value: "20" } });
    // A transcript cut lands while the user is still moving the slider.
    rerender(<ReframeControl mode="face" edits={edits([{ start: 1, end: 2 }])} save={save} onPreview={onPreview} />);
    fireEvent.change(slider, { target: { value: "-30" } });
    expect(onPreview).toHaveBeenLastCalledWith(-0.3);
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save).toHaveBeenCalledWith({ ...edits([{ start: 1, end: 2 }]), reframe: { offsetX: -0.3 } });
  });

  it("says whether the crop follows a face", () => {
    render(<ReframeControl mode="center" edits={edits([])} save={vi.fn()} onPreview={vi.fn()} />);
    expect(screen.getByText("centrado")).toBeTruthy();
  });
});
