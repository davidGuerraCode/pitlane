import type { Copy } from "@pitlane/pipeline";
import { useCallback, useEffect, useState } from "react";
import { generateCopy, getCopy, putCopy } from "../api.ts";
import { type AgentResult, TaskNote, useAgentTask } from "./AgentTask.tsx";

const LIMITS = { caption: 2200, hashtags: 30, title: 100, description: 5000 };
const toTags = (s: string) =>
  s
    .split(/[\s,]+/)
    .map((t) => t.replace(/^#/, ""))
    .filter(Boolean);

function Count({ n, max }: { n: number; max: number }) {
  return <span className={`text-xs ${n > max ? "text-error" : "opacity-50"}`}>{`${n}/${max}`}</span>;
}

/** Text to publish on Instagram Reels, TikTok and YouTube Shorts: Claude's draft, edited here. */
export function CopyPanel({ id, agent }: { id: string; agent: AgentResult }) {
  const task = useAgentTask(agent);
  const [draft, setDraft] = useState<Copy | null>(null);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(() => {
    getCopy(id).then(
      (c) => {
        setDraft(c);
        setDirty(false);
      },
      (e: Error) => setError(e.message),
    );
  }, [id]);
  useEffect(() => {
    void agent.tick;
    load();
  }, [load, agent.tick]);

  const set = <K extends keyof Copy>(net: K, patch: Partial<Copy[K]>) => {
    if (!draft) return;
    setDraft({ ...draft, [net]: { ...draft[net], ...patch } });
    setDirty(true);
  };
  const save = () =>
    draft &&
    putCopy(id, draft).then(
      (c) => {
        setDraft(c);
        setDirty(false);
        setError(null);
      },
      (e: Error) => setError(e.message),
    );

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-2">
        <h3 className="section-label">Copy</h3>
        <button
          type="button"
          className="btn btn-xs btn-soft btn-primary ml-auto"
          disabled={task.waiting}
          onClick={() => task.start(() => generateCopy(id))}
        >
          Generar copy
        </button>
        {dirty && (
          <button type="button" className="btn btn-xs" onClick={save}>
            Guardar
          </button>
        )}
      </div>
      <TaskNote task={task} />
      {draft &&
        (["instagram", "tiktok"] as const).map((net) => (
          <fieldset key={net} className="fieldset">
            <legend className="fieldset-legend">{net === "instagram" ? "Instagram Reels" : "TikTok"}</legend>
            <textarea
              className="textarea h-20 w-full text-xs"
              aria-label={`Texto ${net}`}
              value={draft[net].caption}
              onChange={(e) => set(net, { caption: e.target.value })}
            />
            <Count n={draft[net].caption.length} max={LIMITS.caption} />
            <input
              className="input input-xs w-full"
              aria-label={`Hashtags ${net}`}
              value={draft[net].hashtags.map((h) => `#${h}`).join(" ")}
              onChange={(e) => set(net, { hashtags: toTags(e.target.value) })}
            />
            <Count n={draft[net].hashtags.length} max={LIMITS.hashtags} />
          </fieldset>
        ))}
      {draft && (
        <fieldset className="fieldset">
          <legend className="fieldset-legend">YouTube Shorts</legend>
          <input
            className="input input-xs w-full"
            aria-label="Título YouTube"
            value={draft.youtube.title}
            onChange={(e) => set("youtube", { title: e.target.value })}
          />
          <Count n={draft.youtube.title.length} max={LIMITS.title} />
          <textarea
            className="textarea h-16 w-full text-xs"
            aria-label="Descripción YouTube"
            value={draft.youtube.description}
            onChange={(e) => set("youtube", { description: e.target.value })}
          />
          <input
            className="input input-xs w-full"
            aria-label="Etiquetas YouTube"
            value={draft.youtube.tags.join(", ")}
            onChange={(e) =>
              set("youtube", {
                tags: e.target.value
                  .split(",")
                  .map((t) => t.trim())
                  .filter(Boolean),
              })
            }
          />
        </fieldset>
      )}
      {!draft && (
        <p className="text-xs text-base-content/60">Claude escribe el texto para cada red a partir del video.</p>
      )}
      {error && <p className="text-xs text-error">{error}</p>}
    </div>
  );
}
