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
}));
vi.mock("../src/api.ts", async (orig) => ({ ...(await orig<typeof import("../src/api.ts")>()), ...api }));
const { StoryPanel } = await import("../src/components/StoryPanel.tsx");

describe("StoryPanel", () => {
  it("shows the server's reason for an invalid edit and keeps apply and historia reel disabled", async () => {
    api.getStory.mockResolvedValue({ story, footage: [{ start: 0, end: 600 }] });
    api.putStory.mockRejectedValue(new Error("los momentos deben ir en el orden del video, sin solaparse"));
    render(<StoryPanel id="p" isClip={false} applied={false} durationSec={600} tick={0} onChanged={vi.fn()} />);
    const starts = await screen.findAllByLabelText("Inicio (s)");
    fireEvent.change(starts[1]!, { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar historia" }));
    expect(await screen.findByText(/los momentos deben ir en el orden del video/)).toBeTruthy();
    expect((screen.getByRole("button", { name: "Aplicar a este video" }) as HTMLButtonElement).disabled).toBe(true);
    expect((screen.getByRole("button", { name: "Crear reel historia" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("offers no historia reel in a clip", async () => {
    api.getStory.mockResolvedValue({ story, footage: [{ start: 0, end: 60 }] });
    render(<StoryPanel id="p" isClip applied={false} durationSec={600} tick={0} onChanged={vi.fn()} />);
    expect(((await screen.findByRole("button", { name: "Aplicar a este video" })) as HTMLButtonElement).disabled).toBe(
      false,
    );
    expect(screen.queryByRole("button", { name: "Crear reel historia" })).toBeNull();
  });
});
