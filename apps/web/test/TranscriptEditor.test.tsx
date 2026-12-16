import type { Edits, Word } from "@pitlane/pipeline";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TranscriptEditor } from "../src/components/TranscriptEditor.tsx";

const w = (text: string, start: number, end: number): Word => ({ text, start, end, probability: 1 });
const words = [w("Hola", 0, 0.4), w("a", 0.4, 0.5), w("todos,", 0.5, 0.9), w("bienvenidos", 1.2, 1.8)];
const none: Edits = { removed: [], restored: [], captionText: [], reframe: { offsetX: 0 }, storyRanges: null };

describe("TranscriptEditor", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("deleting selected words saves one manual cut after the typing pause", async () => {
    const save = vi.fn().mockResolvedValue(undefined);
    render(<TranscriptEditor words={words} cuts={null} edits={none} captions={null} dropped={[]} save={save} />);
    fireEvent.click(screen.getByText("a"));
    fireEvent.click(screen.getByText("todos,"), { shiftKey: true });
    fireEvent.keyDown(screen.getByRole("textbox", { name: "Transcripción" }), { key: "Backspace" });
    expect(save).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(save).toHaveBeenCalledTimes(1);
    expect(save.mock.calls[0]![0]).toEqual({ ...none, removed: [{ start: 0.4, end: 0.9 }] });
    expect(screen.getByText("todos,").className).toMatch(/line-through/);
  });

  it("keeps a cut whose save is still in flight when an older project refresh arrives", async () => {
    // A refresh started before the PUT finished must not wipe the cut; the next cut would then overwrite it.
    let finish = () => {};
    const save = vi.fn((_e: Edits) => new Promise<void>((r) => (finish = r)));
    const props = { words, cuts: null, captions: null, dropped: [], save };
    const { rerender } = render(<TranscriptEditor {...props} edits={none} />);
    const box = () => screen.getByRole("textbox", { name: "Transcripción" });
    fireEvent.click(screen.getByText("a"));
    fireEvent.keyDown(box(), { key: "Backspace" });
    await act(() => vi.advanceTimersByTimeAsync(600));
    rerender(<TranscriptEditor {...props} edits={{ ...none }} />); // stale refresh, from before the PUT
    expect(screen.getByText("a").className).toMatch(/line-through/);
    finish();
    fireEvent.click(screen.getByText("bienvenidos"));
    fireEvent.keyDown(box(), { key: "Backspace" });
    await act(() => vi.advanceTimersByTimeAsync(600));
    expect(save.mock.calls.at(-1)![0].removed).toEqual([
      { start: 0.4, end: 0.5 },
      { start: 1.2, end: 1.8 },
    ]);
  });

  it("shows segments Whisper invented as discarded", () => {
    render(
      <TranscriptEditor
        words={[]}
        cuts={null}
        edits={none}
        captions={null}
        dropped={[{ text: "¡Suscríbete al canal!", start: 27.2, end: 30, reason: "known-phrase" }]}
        save={vi.fn()}
      />,
    );
    expect(screen.getByText(/¡Suscríbete al canal!/).closest("[data-dropped]")?.textContent).toMatch(/descartado/);
  });
});
