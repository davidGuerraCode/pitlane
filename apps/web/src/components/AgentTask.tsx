import { useEffect, useState } from "react";

/** The latest agent task outcome: `tick` grows with every finished task; `message` is Claude's explanation when it changed nothing (or the error). */
export type AgentResult = { tick: number; message: string | null };

/** Start an agent task from a panel and follow it until its card (or error) arrives. */
export function useAgentTask(agent: AgentResult) {
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    if (startedAt !== null && agent.tick > startedAt) {
      setStartedAt(null);
      setNote(agent.message);
    }
  }, [agent, startedAt]);
  return {
    waiting: startedAt !== null,
    note,
    start(post: () => Promise<unknown>) {
      setNote(null);
      setStartedAt(agent.tick);
      post().catch((e: Error) => {
        setStartedAt(null);
        setNote(e.message);
      });
    },
  };
}

export function TaskNote({ task }: { task: { waiting: boolean; note: string | null } }) {
  if (task.waiting)
    return (
      <p className="flex items-center gap-2 text-sm opacity-70">
        <span className="loading loading-dots loading-xs" />
        Claude está trabajando…
      </p>
    );
  if (!task.note) return null;
  return <p className="max-h-48 overflow-auto whitespace-pre-wrap rounded-box bg-base-200 p-3 text-xs">{task.note}</p>;
}
