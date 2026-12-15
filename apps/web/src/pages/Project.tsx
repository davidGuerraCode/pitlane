import { useEffect, useState } from "react";
import { putEdits, run, useProject } from "../api.ts";
import { StageRail } from "../components/StageRail.tsx";
import { TranscriptEditor } from "../components/TranscriptEditor.tsx";

const NO_EDITS = { removed: [], restored: [], captionText: [] };

export function Project({ id }: { id: string }) {
  const live = useProject(id);
  const { project, job } = live;
  const [agentOpen, setAgentOpen] = useState(false);
  const [brandOpen, setBrandOpen] = useState(true);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setAgentOpen((o) => !o);
      }
      if (e.key === "Escape") setAgentOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (live.error) return <p className="p-8 text-error">{live.error}</p>;
  if (!project) return <p className="p-8 loading loading-dots" />;
  const ride = project.state.preset === "rodada-con-musica";

  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-wrap items-center gap-4 border-b border-base-300 px-4 py-2">
        <a href="/" className="font-bold">
          Pitlane
        </a>
        <span className="opacity-70">{project.state.title}</span>
        <StageRail status={project.status} onRun={(stage) => run(id, { only: stage, force: true })} />
        <span className="ml-auto flex items-center gap-2 text-xs opacity-70">
          {job !== "idle" && <span className="loading loading-spinner loading-xs" />}
          {job === "running" ? "procesando…" : job === "queued" ? "en cola" : ""}
          <button type="button" className="btn btn-sm" onClick={() => setAgentOpen(true)}>
            Agente <kbd className="kbd kbd-xs">⌘K</kbd>
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBrandOpen((o) => !o)}>
            Brand Kit
          </button>
        </span>
      </header>
      <div
        className={`grid min-h-0 flex-1 gap-4 p-4 ${brandOpen ? "grid-cols-[320px_minmax(0,1fr)_300px]" : "grid-cols-[320px_minmax(0,1fr)]"}`}
      >
        <section data-slot="preview" className="min-w-0 overflow-auto" />
        <section data-slot="work" className="min-w-0 overflow-auto">
          {ride ? (
            <p className="opacity-60">Línea de tiempo de la rodada</p>
          ) : project.transcript ? (
            <TranscriptEditor
              words={project.transcript.words}
              cuts={project.cuts}
              edits={project.edits ?? NO_EDITS}
              captions={project.captions}
              dropped={project.transcript.dropped}
              save={(e) => putEdits(id, e)}
            />
          ) : (
            <p className="opacity-60">La transcripción aparece aquí cuando termine la etapa de transcripción.</p>
          )}
        </section>
        {brandOpen && <aside data-slot="brand" className="min-w-0 overflow-auto" />}
      </div>
      {agentOpen && <div data-slot="agent" />}
    </div>
  );
}
