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
import { CopyPanel } from "../components/CopyPanel.tsx";
import { EmptyState } from "../components/EmptyState.tsx";
import { FinalPanel } from "../components/FinalPanel.tsx";
import { HighlightsPanel } from "../components/HighlightsPanel.tsx";
import { IdeaPanel } from "../components/IdeaPanel.tsx";
import { Logo } from "../components/Logo.tsx";
import { LutCompare } from "../components/LutCompare.tsx";
import { MusicToggle } from "../components/MusicToggle.tsx";
import { Panel } from "../components/Panel.tsx";
import { PreviewPane } from "../components/PreviewPane.tsx";
import { ReframeControl } from "../components/ReframeControl.tsx";
import { RideTimeline } from "../components/RideTimeline.tsx";
import { StageRail } from "../components/StageRail.tsx";
import { StoryPanel } from "../components/StoryPanel.tsx";
import { TranscriptEditor } from "../components/TranscriptEditor.tsx";
import { jobError } from "../jobError.ts";

type WorkTab = "momentos" | "editar" | "historia" | "idea";
const NO_EDITS: Edits = { removed: [], restored: [], captionText: [], reframe: { offsetX: 0 }, storyRanges: null };

export function Project({ id }: { id: string }) {
  const live = useProject(id);
  const { project, job } = live;
  const runError = jobError(live.runner);
  const [agentOpen, setAgentOpen] = useState(false);
  const [brandOpen, setBrandOpen] = useState(true);
  // Cards from earlier sessions; this session's arrive as live agent events.
  const [history, setHistory] = useState<ResultCard[]>([]);
  const [tab, setTab] = useState<WorkTab | null>(null);
  // Slider position shown in the live preview before the debounced save lands.
  const [liveOffset, setLiveOffset] = useState<number | null>(null);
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
  const clip = project.state.clip;
  const edits = project.edits ?? NO_EDITS;
  // Agent task results (picks, story, script, copy) arrive as cards: reload the panels.
  const finished = live.agent.filter((e) => e.type === "card" || e.type === "error");
  const last = finished.at(-1);
  const agent = {
    tick: finished.length,
    // Claude's own words when a task changed nothing (it declined, or a write was refused); or the error.
    message:
      last?.type === "error"
        ? last.message
        : last?.type === "card" && last.card.changed.length === 0
          ? last.card.summary
          : null,
  };
  const tick = agent.tick;
  const hasMoments = !clip && project.state.stages.highlights?.status === "done";
  const tabs: [WorkTab, string][] = [
    ...(hasMoments ? [["momentos", "Momentos"] as [WorkTab, string]] : []),
    ["editar", ride ? "Rodada" : "Transcripción"],
    ["historia", "Historia"],
    ["idea", "Idea"],
  ];
  const current = tab ?? (!project.media ? "idea" : hasMoments ? "momentos" : "editar");
  const render = project.state.stages.render;
  const shown = liveOffset === null ? project : { ...project, edits: { ...edits, reframe: { offsetX: liveOffset } } };

  return (
    <div className="flex h-screen flex-col">
      <header className="flex flex-wrap items-center gap-4 border-b border-base-300 bg-base-100 px-4 py-2">
        <a href="/" aria-label="Pitlane">
          <Logo />
        </a>
        <span className="text-base-content/80">
          {project.state.title}
          {clip && <span className="ml-2 text-xs opacity-60">clip de {clip.parentId}</span>}
        </span>
        <StageRail
          status={project.status}
          onRun={(stage) => run(id, { only: stage, force: true })}
          onRunAll={() => run(id, {})}
        />
        <span className="ml-auto flex items-center gap-2 text-xs text-base-content/70">
          {job !== "idle" && <span className="loading loading-spinner loading-xs" />}
          {job === "running" ? "procesando…" : job === "queued" ? "en cola" : ""}
          <button type="button" className="btn btn-sm btn-soft btn-primary" onClick={() => setAgentOpen(true)}>
            Agente <kbd className="kbd kbd-xs">⌘K</kbd>
          </button>
          <button type="button" className="btn btn-sm btn-ghost" onClick={() => setBrandOpen((o) => !o)}>
            Brand Kit
          </button>
        </span>
      </header>
      {runError && (
        <div role="alert" className="alert alert-soft alert-warning rounded-none px-4 py-2 text-sm">
          {runError}
        </div>
      )}
      <div
        className={`grid min-h-0 flex-1 gap-4 p-4 ${brandOpen ? "grid-cols-[320px_minmax(0,1fr)_300px]" : "grid-cols-[320px_minmax(0,1fr)]"}`}
      >
        <section data-slot="preview" className="min-w-0 space-y-4 overflow-auto">
          <PreviewPane id={id} project={shown} onChanged={live.refresh} />
          {clip && project.media && (
            <Panel>
              <ReframeControl
                mode={project.reframe?.mode ?? null}
                edits={edits}
                save={(e) => putEdits(id, e)}
                onPreview={setLiveOffset}
              />
            </Panel>
          )}
          {project.media && (
            <Panel>
              <MusicToggle
                preset={project.state.preset}
                music={project.state.music ?? null}
                save={(m) => void patchSettings(id, m)}
              />
            </Panel>
          )}
          {project.state.review?.approved && (
            <Panel>
              <CopyPanel id={id} agent={agent} />
            </Panel>
          )}
          {render?.status === "done" && (
            <Panel>
              <FinalPanel id={id} outputs={render.outputs} version={render.updatedAt ?? ""} tick={tick} />
            </Panel>
          )}
          {project.media && (
            <LutCompare
              compareUrl={`${fileUrl(id, project.media.proxy).replace(/[^/]+$/, "grade-compare.jpg")}?v=${project.state.stages.color?.inputHash ?? ""}`}
              skipReason={project.status.find((s) => s.name === "color")?.skipReason ?? null}
            />
          )}
        </section>
        <section data-slot="work" className="min-w-0 space-y-4 overflow-auto">
          <div role="tablist" className="tabs tabs-border tabs-sm">
            {tabs.map(([t, label]) => (
              <button
                key={t}
                type="button"
                role="tab"
                className={`tab ${current === t ? "tab-active" : ""}`}
                onClick={() => setTab(t)}
              >
                {label}
              </button>
            ))}
          </div>
          {current === "momentos" && project.media ? (
            <HighlightsPanel
              id={id}
              durationSec={project.media.durationSec}
              waveformUrl={`/api/projects/${encodeURIComponent(id)}/waveform.png?v=${project.state.stages.ingest?.inputHash ?? ""}`}
              agent={agent}
            />
          ) : current === "historia" ? (
            project.media ? (
              <StoryPanel
                id={id}
                isClip={!!clip}
                applied={!!edits.storyRanges}
                durationSec={project.media.durationSec}
                agent={agent}
                onChanged={live.refresh}
              />
            ) : (
              <EmptyState icon="✦" title="Importa un clip para que Claude proponga una historia." />
            )
          ) : current === "idea" ? (
            <IdeaPanel id={id} agent={agent} />
          ) : ride ? (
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
              edits={edits}
              captions={project.captions}
              dropped={project.transcript.dropped}
              save={(e) => putEdits(id, e)}
            />
          ) : (
            <EmptyState icon="¶" title="La transcripción aparece aquí cuando termine la etapa de transcripción." />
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
