import { useCallback, useEffect, useRef, useState } from "react";
import { getIdea, type Idea, type IdeaName, ideaTask, putIdea } from "../api.ts";
import { type AgentResult, TaskNote, useAgentTask } from "./AgentTask.tsx";
import { Markdown } from "./Markdown.tsx";

const AUTOSAVE_MS = 800;

/** A generated text (script or shot list): rendered Markdown, editable in place. */
function Doc({ label, text, save }: { label: string; text: string; save: (md: string) => Promise<unknown> }) {
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <section className="card border border-base-300 bg-base-200">
      <div className="card-body gap-2 p-4">
        <div className="flex items-center gap-2">
          <h3 className="font-semibold">{label}</h3>
          {editing === null ? (
            <button type="button" className="btn btn-xs btn-ghost ml-auto" onClick={() => setEditing(text)}>
              Editar
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-xs btn-soft btn-primary ml-auto"
              onClick={() =>
                save(editing).then(
                  () => setEditing(null),
                  (e: Error) => setError(e.message),
                )
              }
            >
              Guardar
            </button>
          )}
        </div>
        {editing === null ? (
          <Markdown text={text} />
        ) : (
          <textarea
            className="textarea h-80 w-full font-mono text-xs"
            aria-label={label}
            value={editing}
            onChange={(e) => setEditing(e.target.value)}
          />
        )}
        {error && <p className="text-xs text-error">{error}</p>}
      </div>
    </section>
  );
}

/** Idea → guion → lista de tomas, before (or without) any footage. */
export function IdeaPanel({ id, agent }: { id: string; agent: AgentResult }) {
  const task = useAgentTask(agent);
  const [idea, setIdea] = useState<Idea | null>(null);
  const [brief, setBrief] = useState("");
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const load = useCallback(() => {
    getIdea(id).then(
      (r) => {
        setIdea(r);
        setBrief((b) => b || r.brief || "");
      },
      (e: Error) => setError(e.message),
    );
  }, [id]);
  useEffect(() => {
    void agent.tick;
    load();
  }, [load, agent.tick]);

  const save = (name: IdeaName, md: string) => putIdea(id, name, md).then(load);
  function typeBrief(text: string) {
    setBrief(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => save("brief", text).catch((e: Error) => setError(e.message)), AUTOSAVE_MS);
  }
  const run = (action: "script" | "shotlist") => task.start(() => ideaTask(id, action));

  return (
    <div className="space-y-4">
      <h2 className="text-lg font-bold">Idea</h2>
      <textarea
        className="textarea h-32 w-full"
        aria-label="Idea"
        placeholder="¿De qué va el video? Lugar, momento, qué quieres contar…"
        value={brief}
        onChange={(e) => typeBrief(e.target.value)}
      />
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={!brief.trim() || task.waiting}
          onClick={() => run("script")}
        >
          Escribir guion
        </button>
        <button
          type="button"
          className="btn btn-sm"
          disabled={!idea?.guion || task.waiting}
          onClick={() => run("shotlist")}
        >
          Lista de tomas
        </button>
      </div>
      <TaskNote task={task} />
      {error && <p className="text-sm text-error">{error}</p>}
      {idea?.guion && <Doc label="Guion" text={idea.guion} save={(md) => save("guion", md)} />}
      {idea?.shotlist && <Doc label="Lista de tomas" text={idea.shotlist} save={(md) => save("shotlist", md)} />}
    </div>
  );
}
