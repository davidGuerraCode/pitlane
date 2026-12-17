import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { MusicToggle } from "../src/components/MusicToggle.tsx";

describe("MusicToggle", () => {
  it("shows a talking reel without music by default and turns it on", () => {
    // TestVideo1 got the Brand Kit's track although nobody asked for music.
    const save = vi.fn();
    render(<MusicToggle preset="reel-hablado" music={null} save={save} />);
    const toggle = screen.getByRole("checkbox", { name: "Música de fondo" }) as HTMLInputElement;
    expect(toggle.checked).toBe(false);
    fireEvent.click(toggle);
    expect(save).toHaveBeenCalledWith({ music: true });
  });

  it("shows a ride with music by default and lets it go", () => {
    const save = vi.fn();
    render(<MusicToggle preset="rodada-con-musica" music={null} save={save} />);
    const toggle = screen.getByRole("checkbox", { name: "Música de fondo" }) as HTMLInputElement;
    expect(toggle.checked).toBe(true);
    fireEvent.click(toggle);
    expect(save).toHaveBeenCalledWith({ music: false });
  });
});
