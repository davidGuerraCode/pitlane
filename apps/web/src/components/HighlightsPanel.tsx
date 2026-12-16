import type { Candidates, Highlights } from "@pitlane/pipeline";
import { useCallback, useEffect, useRef, useState } from "react";
import { createClips, fallbackHighlights, getHighlights, pickHighlights, putHighlights } from "../api.ts";
import { playhead, usePlayhead } from "../playhead.ts";
import { type AgentResult, TaskNote, useAgentTask } from "./AgentTask.tsx";
import { EmptyState } from "./EmptyState.tsx";

const HOOK_MAX = 90;
const TITLE_MAX = 60;
type Pick = Highlights["picks"][number];

const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

function Counter({ value, max }: { value: string; max: number }) {
  const over = value.length > max;
  return <span className={`text-xs ${over ? "text-error" : "opacity-50"}`}>{`${value.length}/${max}`}</span>;
}

/** Moments of a long video: candidates over the waveform, Claude's (or the fallback's) picks, then the clips. */
export function HighlightsPanel({
  id,
  durationSec,
  waveformUrl,
  agent,
}: {
  id: string;
  durationSec: number;
  waveformUrl: string;
  /** Agent task outcomes: reload when one arrives (Claude's picks) and show Claude's note. */
  agent: AgentResult;
}) {
  const [candidates, setCandidates] = useState<Candidates | null>(null);
  const [draft, setDraft] = useState<Highlights | null>(null);
  const [dirty, setDirty] = useState(false);
  const [clips, setClips] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = usePlayhead();

  const load = useCallback(() => {
    getHighlights(id).then(
      (r) => {
        setCandidates(r.candidates);
        setDraft(r.highlights);
        setDirty(false);
      },
      (e: Error) => setError(e.message),
    );
  }, [id]);
  const task = useAgentTask(agent);
  // A finished agent task reloads the panel, but never over edits the user has not saved.
  const dirtyNow = useRef(dirty);
  dirtyNow.current = dirty;
  useEffect(() => {
    void agent.tick;
    if (!dirtyNow.current) load();
  }, [load, agent.tick]);

  async function act<T>(f: () => Promise<T>, then?: (r: T) => void) {
    setError(null);
    setBusy(true);
    try {
      const r = await f();
      then?.(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const save = (h: Highlights) =>
    act(
      () => putHighlights(id, h),
      (saved) => {
        setDraft(saved);
        setDirty(false);
      },
    );
  const edit = (i: number, patch: Partial<Pick>) => {
    if (!draft) return;
    setDraft({ approved: false, picks: draft.picks.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
    setDirty(true);
  };
  const remove = (i: number) => {
    if (!draft) return;
    setDraft({ approved: false, picks: draft.picks.filter((_, j) => j !== i) });
    setDirty(true);
  };

  const invalid = draft?.picks.some(
    (p) => !p.hook.trim() || p.hook.length > HOOK_MAX || !p.title.trim() || p.title.length > TITLE_MAX,
  );
  const bar = (start: number, end: number) => ({
    left: `${(start / durationSec) * 100}%`,
    width: `${((end - start) / durationSec) * 100}%`,
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">Momentos</h2>
        <button
          type="button"
          className="btn btn-sm btn-soft btn-primary ml-auto"
          disabled={busy || task.waiting || !candidates}
          onClick={() => task.start(() => pickHighlights(id))}
        >
          Elegir con Claude
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={busy || !candidates}
          onClick={() =>
            act(
              () => fallbackHighlights(id),
              (h) => {
                setDraft(h);
                setDirty(false);
              },
            )
          }
        >
          Usar los mejores sin Claude
        </button>
      </div>

      <TaskNote task={task} />
      {/* Click to move the preview there; the line follows the preview. */}
      <button
        type="button"
        aria-label="Línea de tiempo: mover la vista previa"
        className="relative block h-20 w-full cursor-pointer overflow-hidden rounded-box bg-base-200"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          if (r.width > 0) playhead.seek(((e.clientX - r.left) / r.width) * durationSec);
        }}
      >
        <img src={waveformUrl} alt="" className="absolute inset-0 h-full w-full object-fill opacity-60" />
        {candidates?.candidates.map((c) => (
          <div
            key={c.id}
            title={c.reasons.join(", ")}
            className="absolute inset-y-0 bg-accent"
            style={{ ...bar(c.start, c.end), opacity: 0.15 + c.score * 0.5 }}
          />
        ))}
        {draft?.picks.map((p) => (
          <div key={p.candidateId} className="absolute bottom-0 h-1.5 bg-primary" style={bar(p.start, p.end)} />
        ))}
        {now !== null && (
          <div
            className="pointer-events-none absolute inset-y-0 w-0.5 bg-base-content"
            style={{ left: `${(now / durationSec) * 100}%` }}
          />
        )}
      </button>

      {!draft && <EmptyState icon="✦" title="Elige los momentos con Claude o usa los mejores candidatos." />}
      {draft && (
        <ol className="space-y-3">
          {draft.picks.map((p, i) => (
            <li
              key={p.candidateId}
              aria-current={now !== null && now >= p.start && now < p.end ? "true" : undefined}
              className="card bg-base-200 aria-[current=true]:ring-2 aria-[current=true]:ring-primary"
            >
              <div className="card-body gap-2 p-3">
                <div className="flex items-center gap-2 text-xs">
                  <button
                    type="button"
                    className="link font-mono"
                    title="Ver en la vista previa"
                    onClick={() => playhead.seek(p.start)}
                  >
                    {`${mmss(p.start)}–${mmss(p.end)} (${Math.round(p.end - p.start)} s)`}
                  </button>
                  <span className="join ml-auto">
                    <button
                      type="button"
                      className="btn btn-xs join-item"
                      onClick={() => edit(i, { start: Math.max(0, p.start - 1) })}
                    >
                      ◀ inicio
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs join-item"
                      onClick={() => edit(i, { start: p.start + 1 })}
                    >
                      inicio ▶
                    </button>
                    <button type="button" className="btn btn-xs join-item" onClick={() => edit(i, { end: p.end - 1 })}>
                      ◀ fin
                    </button>
                    <button
                      type="button"
                      className="btn btn-xs join-item"
                      onClick={() => edit(i, { end: Math.min(durationSec, p.end + 1) })}
                    >
                      fin ▶
                    </button>
                  </span>
                  <button type="button" className="btn btn-xs btn-ghost" onClick={() => remove(i)}>
                    Quitar
                  </button>
                </div>
                <label className="flex items-center gap-2">
                  <span className="w-12 text-xs opacity-70">Gancho</span>
                  <input
                    className="input input-sm flex-1"
                    value={p.hook}
                    onChange={(e) => edit(i, { hook: e.target.value })}
                  />
                  <Counter value={p.hook} max={HOOK_MAX} />
                </label>
                <label className="flex items-center gap-2">
                  <span className="w-12 text-xs opacity-70">Título</span>
                  <input
                    className="input input-sm flex-1"
                    value={p.title}
                    onChange={(e) => edit(i, { title: e.target.value })}
                  />
                  <Counter value={p.title} max={TITLE_MAX} />
                </label>
              </div>
            </li>
          ))}
        </ol>
      )}

      {draft && (
        <div className="flex flex-wrap gap-2">
          {dirty && (
            <button
              type="button"
              className="btn btn-sm"
              disabled={busy || invalid || draft.picks.length === 0}
              onClick={() => save(draft)}
            >
              Guardar cambios
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm btn-primary"
            disabled={busy || invalid || draft.picks.length === 0 || (draft.approved && !dirty)}
            onClick={() => save({ ...draft, approved: true })}
          >
            Aprobar momentos
          </button>
          <button
            type="button"
            className="btn btn-sm btn-outline btn-primary"
            disabled={busy || !draft.approved || dirty}
            onClick={() =>
              act(
                () => createClips(id),
                (r) => setClips([...r.created, ...r.existing]),
              )
            }
          >
            Crear clips
          </button>
        </div>
      )}
      {error && <p className="text-sm text-error">{error}</p>}
      {clips.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {clips.map((c) => (
            <li key={c}>
              <a className="link" href={`/p/${encodeURIComponent(c)}`}>
                {c}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
