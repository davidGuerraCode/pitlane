import type { Story } from "@pitlane/pipeline";
import { useCallback, useEffect, useRef, useState } from "react";
import { applyStory, createStoryReel, getStory, putStory, removeStory, suggestStory } from "../api.ts";
import { type AgentResult, TaskNote, useAgentTask } from "./AgentTask.tsx";
import { EmptyState } from "./EmptyState.tsx";

type Beat = Story["beats"][number];
const ROLES: [Beat["role"], string][] = [
  ["gancho", "Gancho"],
  ["inicio", "Inicio"],
  ["desarrollo", "Desarrollo"],
  ["climax", "Clímax"],
  ["cierre", "Cierre"],
];
/** A video longer than the longest story reel can get its own historia reel. */
const REEL_MAX_SEC = 90;

/** Claude's story for this video: edit the beats, approve, then apply it here or make a historia reel. */
export function StoryPanel({
  id,
  isClip,
  applied,
  durationSec,
  agent,
  onChanged,
}: {
  id: string;
  isClip: boolean;
  /** edits.storyRanges is set. */
  applied: boolean;
  durationSec: number;
  /** Agent task outcomes: reload when one arrives (Claude's story) and show Claude's note. */
  agent: AgentResult;
  onChanged: () => void;
}) {
  const [draft, setDraft] = useState<Story | null>(null);
  const [dirty, setDirty] = useState(false);
  const [reel, setReel] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    getStory(id).then(
      (r) => {
        setDraft(r.story);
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
      then?.(await f());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  const save = (s: Story) =>
    act(
      () => putStory(id, s),
      (saved) => {
        setDraft(saved);
        setDirty(false);
      },
    );
  const change = (patch: Partial<Story>) => {
    if (!draft) return;
    setDraft({ ...draft, ...patch, approved: false });
    setDirty(true);
  };
  const editBeat = (i: number, patch: Partial<Beat>) =>
    draft && change({ beats: draft.beats.map((b, j) => (j === i ? { ...b, ...patch } : b)) });

  const ready = !!draft?.approved && !dirty && !error;
  const total = draft ? draft.beats.reduce((s, b) => s + (b.end - b.start), 0) : 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-lg font-bold">Historia</h2>
        <button
          type="button"
          className="btn btn-sm btn-soft btn-primary ml-auto"
          disabled={busy || task.waiting}
          onClick={() => task.start(() => suggestStory(id))}
        >
          Sugerir historia
        </button>
      </div>
      <TaskNote task={task} />
      {!draft && <EmptyState icon="✦" title="Claude propone un arco de 3 a 8 momentos de este video, en orden." />}
      {draft && (
        <>
          <input
            className="input input-sm w-full font-semibold"
            aria-label="Título"
            value={draft.title}
            onChange={(e) => change({ title: e.target.value })}
          />
          <input
            className="input input-sm w-full"
            aria-label="Logline"
            value={draft.logline}
            onChange={(e) => change({ logline: e.target.value })}
          />
          <div className="relative h-6 rounded-box bg-base-200">
            {draft.beats.map((b, i) => (
              <div
                // biome-ignore lint/suspicious/noArrayIndexKey: beats keep their order; edits change them in place
                key={i}
                title={b.role}
                className={`absolute inset-y-0 ${b.role === "gancho" ? "bg-secondary" : "bg-primary"}`}
                style={{
                  left: `${(b.start / durationSec) * 100}%`,
                  width: `${Math.max(0.4, ((b.end - b.start) / durationSec) * 100)}%`,
                }}
              />
            ))}
          </div>
          <p className="text-xs opacity-60">{Math.round(total)} s en total</p>
          <ol className="space-y-2">
            {draft.beats.map((b, i) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: beats keep their order; edits change them in place
              <li key={i} className="card bg-base-200">
                <div className="card-body grid grid-cols-[auto_1fr_1fr] gap-2 p-3 text-sm">
                  <select
                    className="select select-xs"
                    aria-label="Papel"
                    value={b.role}
                    onChange={(e) => editBeat(i, { role: e.target.value as Beat["role"] })}
                  >
                    {ROLES.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                  <label className="flex items-center gap-1 text-xs">
                    Inicio (s)
                    <input
                      type="number"
                      step="0.1"
                      aria-label="Inicio (s)"
                      className="input input-xs w-20"
                      value={b.start}
                      onChange={(e) => editBeat(i, { start: Number(e.target.value) })}
                    />
                  </label>
                  <label className="flex items-center gap-1 text-xs">
                    Fin (s)
                    <input
                      type="number"
                      step="0.1"
                      aria-label="Fin (s)"
                      className="input input-xs w-20"
                      value={b.end}
                      onChange={(e) => editBeat(i, { end: Number(e.target.value) })}
                    />
                  </label>
                  <input
                    className="input input-xs col-span-3"
                    placeholder="Texto en pantalla"
                    aria-label="Texto en pantalla"
                    value={b.onScreenText}
                    onChange={(e) => editBeat(i, { onScreenText: e.target.value })}
                  />
                  <input
                    className="input input-xs col-span-3"
                    placeholder="Voz en off (opcional)"
                    aria-label="Voz en off"
                    value={b.narration ?? ""}
                    onChange={(e) => editBeat(i, { narration: e.target.value || null })}
                  />
                </div>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap gap-2">
            {dirty && (
              <button type="button" className="btn btn-sm" disabled={busy} onClick={() => save(draft)}>
                Guardar historia
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={busy || (draft.approved && !dirty)}
              onClick={() => save({ ...draft, approved: true })}
            >
              Aprobar historia
            </button>
            {applied ? (
              <button
                type="button"
                className="btn btn-sm"
                disabled={busy}
                onClick={() => act(() => removeStory(id), onChanged)}
              >
                Quitar historia
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-sm btn-outline btn-primary"
                disabled={busy || !ready}
                onClick={() => act(() => applyStory(id), onChanged)}
              >
                Aplicar a este video
              </button>
            )}
            {!isClip && durationSec > REEL_MAX_SEC && (
              <button
                type="button"
                className="btn btn-sm btn-outline btn-primary"
                disabled={busy || !ready}
                onClick={() =>
                  act(
                    () => createStoryReel(id),
                    (r) => setReel(r.created ?? r.existing),
                  )
                }
              >
                Crear reel historia
              </button>
            )}
          </div>
        </>
      )}
      {error && <p className="text-sm text-error">{error}</p>}
      {reel && (
        <a className="link" href={`/p/${encodeURIComponent(reel)}`}>
          {reel}
        </a>
      )}
    </div>
  );
}
