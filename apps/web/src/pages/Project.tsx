import type { Edits } from "@pitlane/pipeline";
import { useEffect, useState } from "react";
import {
  approveCard,
  fileUrl,
  getCards,
  patchSettings,
  putEdits,
  type ResultCard,
  run,
  sendAgent,
  undoCard,
  useProject,
} from "../api.ts";
import { AgentDrawer } from "../components/AgentDrawer.tsx";
import { BrandPanel } from "../components/BrandPanel.tsx";
import { LutCompare } from "../components/LutCompare.tsx";
import { PreviewPane } from "../components/PreviewPane.tsx";
import { RideTimeline } from "../components/RideTimeline.tsx";
import { StageRail } from "../components/StageRail.tsx";
import { TranscriptEditor } from "../components/TranscriptEditor.tsx";

const NO_EDITS: Edits = { removed: [], restored: [], captionText: [], reframe: { offsetX: 0 }, storyRanges: null };

export function Project({ id }: { id: string }) {
  const live = useProject(id);
  const { project, job } = live;
  const [agentOpen, setAgentOpen] = useState(false);
  const [brandOpen, setBrandOpen] = useState(true);
  // Cards from earlier sessions; this session's arrive as live agent events.
  const [history, setHistory] = useState<ResultCard[]>([]);
  useEffect(() => {
    getCards(id).then(setHistory, () => setHistory([]));
  }, [id]);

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
        <section data-slot="preview" className="min-w-0 space-y-4 overflow-auto">
          <PreviewPane id={id} project={project} onChanged={live.refresh} />
          {project.media && (
            <LutCompare
              compareUrl={`${fileUrl(id, project.media.proxy).replace(/[^/]+$/, "grade-compare.jpg")}?v=${project.state.stages.color?.inputHash ?? ""}`}
              skipReason={project.status.find((s) => s.name === "color")?.skipReason ?? null}
            />
          )}
        </section>
        <section data-slot="work" className="min-w-0 overflow-auto">
          {ride ? (
            <RideTimeline
              waveformUrl={`/api/projects/${encodeURIComponent(id)}/waveform.png?v=${project.state.stages.ingest?.inputHash ?? ""}`}
              wind={project.state.wind}
              musicBalanceDb={project.state.musicBalanceDb}
              onChange={(s) => void patchSettings(id, s)}
            />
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
        {brandOpen && (
          <aside data-slot="brand" className="min-w-0 overflow-auto">
            <BrandPanel onChanged={live.refresh} />
          </aside>
        )}
      </div>
      {agentOpen && (
        <AgentDrawer
          preset={project.state.preset}
          events={live.agent}
          history={history}
          onClose={() => setAgentOpen(false)}
          send={(m) => sendAgent(id, m)}
          undo={(c) => undoCard(id, c)}
          approve={(c) => approveCard(id, c)}
        />
      )}
    </div>
  );
}
