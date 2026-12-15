import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LutCompare } from "../src/components/LutCompare.tsx";
import { RideTimeline } from "../src/components/RideTimeline.tsx";

describe("RideTimeline", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("sends one balance change when the slider stops, not one re-mix per step", async () => {
    const onChange = vi.fn();
    render(<RideTimeline waveformUrl="/w.png" wind="low" musicBalanceDb={null} onChange={onChange} />);
    const slider = screen.getByRole("slider", { name: /Música ↔ Moto/ });
    expect((slider as HTMLInputElement).value).toBe("0");
    for (const v of ["-1", "-2", "-3"]) fireEvent.change(slider, { target: { value: v } });
    await act(() => vi.advanceTimersByTimeAsync(499));
    expect(onChange).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1));
    expect(onChange).toHaveBeenCalledExactlyOnceWith({ musicBalanceDb: -3 });
  });

  it("changes wind reduction right away", () => {
    const onChange = vi.fn();
    render(<RideTimeline waveformUrl="/w.png" wind="low" musicBalanceDb={2} onChange={onChange} />);
    fireEvent.change(screen.getByRole("combobox", { name: /viento/i }), { target: { value: "high" } });
    expect(onChange).toHaveBeenCalledWith({ wind: "high" });
  });
});

describe("LutCompare", () => {
  it("says why there is no grade instead of showing a stale comparison", () => {
    render(<LutCompare compareUrl="/c.jpg" skipReason="sin LUT que aplicar" />);
    expect(screen.getByText("sin LUT: sin LUT que aplicar")).toBeTruthy();
    expect(screen.queryByRole("img")).toBeNull();
  });
});
