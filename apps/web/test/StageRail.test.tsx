import type { StageView } from "@pitlane/pipeline";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StageRail } from "../src/components/StageRail.tsx";

const view = (name: string, over: Partial<StageView> = {}): StageView => ({
  name,
  status: "done",
  current: true,
  skipReason: null,
  error: null,
  ...over,
});

describe("StageRail", () => {
  it("flags only the stale stage and re-runs exactly that one", () => {
    // After a Brand Kit caption-style change only captions (and what follows) is out of date.
    const onRun = vi.fn();
    render(
      <StageRail
        status={[
          view("cut-silences"),
          view("captions", { current: false }),
          view("color", { status: "skipped", skipReason: "sin LUT que aplicar" }),
        ]}
        onRun={onRun}
      />,
    );
    expect(screen.getAllByText("desactualizada")).toHaveLength(1);
    expect(screen.getByTestId("stage-captions").textContent).toContain("desactualizada");
    expect(screen.getByTestId("stage-color").getAttribute("title")).toContain("sin LUT que aplicar");
    fireEvent.click(screen.getByRole("button", { name: "re-ejecutar captions" }));
    expect(onRun).toHaveBeenCalledWith("captions");
  });

  it("shows a failed stage's error", () => {
    render(
      <StageRail
        status={[view("audio", { status: "failed", current: false, error: "music file not found" })]}
        onRun={() => {}}
      />,
    );
    expect(screen.getByTestId("stage-audio").getAttribute("title")).toContain("music file not found");
    expect(screen.queryByText("desactualizada")).toBeNull();
  });
});
