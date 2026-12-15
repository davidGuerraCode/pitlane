import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AgentEvent, ResultCard } from "../src/api.ts";
import { AgentDrawer } from "../src/components/AgentDrawer.tsx";

const failed: ResultCard = {
  id: "2026-12-14T10-00-00Z-agent",
  snapshotId: "2026-12-14T10-00-00Z-agent",
  summary: "Corté la intro.",
  changed: ["edits.json"],
  run: "failed",
  error: "range end must be greater than start",
  status: "pending",
};

function setup(events: AgentEvent[], preset = "reel-hablado") {
  const api = {
    send: vi.fn().mockResolvedValue(undefined),
    undo: vi.fn().mockResolvedValue({ ...failed, status: "undone" }),
    approve: vi.fn().mockResolvedValue({ ...failed, status: "approved" }),
  };
  render(<AgentDrawer preset={preset} events={events} history={[]} onClose={() => {}} {...api} />);
  return api;
}

describe("AgentDrawer", () => {
  it("makes Deshacer the way out of a change that broke the pipeline", async () => {
    const api = setup([
      { type: "text", text: "Voy a cortar la intro." },
      { type: "tool", name: "Edit", input: { file_path: "projects/p/02_work/edits.json" } },
      { type: "card", card: failed },
    ]);
    expect(screen.getByText("Edit projects/p/02_work/edits.json")).toBeTruthy();
    expect(screen.getByText(/range end must be greater than start/)).toBeTruthy();
    const undo = screen.getByRole("button", { name: "Deshacer" });
    expect(undo.className).toMatch(/btn-error/);
    expect(screen.getByRole("button", { name: "Aprobar" }).className).not.toMatch(/btn-primary/);
    fireEvent.click(undo);
    expect(api.undo).toHaveBeenCalledWith(failed.id);
    await waitFor(() => expect(screen.getByText("deshecho")).toBeTruthy());
    expect(screen.queryByRole("button", { name: "Deshacer" })).toBeNull();
  });

  it("stays busy while the agent streams text, until its card arrives", () => {
    const api = { send: vi.fn().mockResolvedValue(undefined), undo: vi.fn(), approve: vi.fn() };
    const props = { preset: "rodada-con-musica", history: [], onClose: () => {}, ...api };
    const { rerender } = render(<AgentDrawer {...props} events={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Más música" }));
    rerender(<AgentDrawer {...props} events={[{ type: "text", text: "Subo la música." }]} />);
    expect(screen.getByRole("button", { name: "Menos viento" })).toHaveProperty("disabled", true);
    rerender(
      <AgentDrawer
        {...props}
        events={[
          { type: "text", text: "Subo la música." },
          { type: "card", card: { ...failed, run: "ok", error: null } },
        ]}
      />,
    );
    expect(screen.getByRole("button", { name: "Menos viento" })).toHaveProperty("disabled", false);
  });

  it("stays usable after the server refuses a message", async () => {
    // A 409 (agent still busy) used to leave the drawer waiting forever with every button disabled.
    const api = {
      send: vi.fn().mockRejectedValue(new Error("el agente sigue trabajando")),
      undo: vi.fn(),
      approve: vi.fn(),
    };
    render(<AgentDrawer preset="rodada-con-musica" events={[]} history={[]} onClose={() => {}} {...api} />);
    fireEvent.click(screen.getByRole("button", { name: "Más música" }));
    await waitFor(() => expect(screen.getByText("el agente sigue trabajando")).toBeTruthy());
    expect(screen.getByRole("button", { name: "Menos viento" })).toHaveProperty("disabled", false);
  });

  it("offers ride prompts on a ride and sends the chip's text", () => {
    const api = setup([], "rodada-con-musica");
    expect(screen.queryByRole("button", { name: "Subtítulos más grandes" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Menos viento" }));
    expect(api.send).toHaveBeenCalledWith("Menos viento");
  });
});
