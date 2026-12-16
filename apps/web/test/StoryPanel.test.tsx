import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const beat = (role: string, start: number, end: number) => ({ role, start, end, onScreenText: "t", narration: null });
const story = {
  title: "La subida",
  logline: "Del valle al puerto",
  beats: [beat("gancho", 5, 12), beat("desarrollo", 30, 40), beat("cierre", 50, 58)],
  approved: true,
};
const api = vi.hoisted(() => ({
  getStory: vi.fn(),
  putStory: vi.fn(),
  applyStory: vi.fn(),
  createStoryReel: vi.fn(),
  suggestStory: vi.fn(),
}));
vi.mock("../src/api.ts", async (orig) => ({ ...(await orig<typeof import("../src/api.ts")>()), ...api }));
const { StoryPanel } = await import("../src/components/StoryPanel.tsx");

describe("StoryPanel", () => {
  it("shows the server's reason for an invalid edit and keeps apply and historia reel disabled", async () => {
    api.getStory.mockResolvedValue({ story, footage: [{ start: 0, end: 600 }] });
    api.putStory.mockRejectedValue(new Error("los momentos deben ir en el orden del video, sin solaparse"));
    render(
      <StoryPanel
        id="p"
        isClip={false}
        applied={false}
        durationSec={600}
        agent={{ tick: 0, message: null }}
        onChanged={vi.fn()}
      />,
    );
    const starts = await screen.findAllByLabelText("Inicio (s)");
    fireEvent.change(starts[1]!, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar historia" }));
    expect(await screen.findByText(/los momentos deben ir en el orden del video/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Aplicar a este video" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Crear reel historia" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers no historia reel in a clip", async () => {
    api.getStory.mockResolvedValue({ story, footage: [{ start: 0, end: 60 }] });
    render(
      <StoryPanel
        id="p"
        isClip
        applied={false}
        durationSec={600}
        agent={{ tick: 0, message: null }}
        onChanged={vi.fn()}
      />,
    );
    expect(((await screen.findByRole("button", { name: "Aplicar a este video" })) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByRole("button", { name: "Crear reel historia" })).toBeNull();
  });
});

describe("StoryPanel while Claude works", () => {
  it("shows that Claude is working, then its explanation when it wrote nothing", async () => {
    // Real run: Claude's write was refused and the panel stayed silent for minutes.
    api.getStory.mockResolvedValue({ story: null, footage: [{ start: 0, end: 98 }] });
    api.suggestStory.mockResolvedValue({ accepted: true });
    const props = { id: "p", isClip: false, applied: false, durationSec: 98, onChanged: vi.fn() };
    const { rerender } = render(<StoryPanel {...props} agent={{ tick: 0, message: null }} />);
    fireEvent.click(await screen.findByRole("button", { name: "Sugerir historia" }));
    expect(await screen.findByText("Claude está trabajando…")).toBeTruthy();
    rerender(<StoryPanel {...props} agent={{ tick: 1, message: "No he podido guardar la historia." }} />);
    expect(await screen.findByText("No he podido guardar la historia.")).toBeTruthy();
    expect(screen.queryByText("Claude está trabajando…")).toBeNull();
  });
});
