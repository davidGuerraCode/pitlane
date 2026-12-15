import { useEffect, useRef, useState } from "react";
import type { AgentEvent, ResultCard as Card } from "../api.ts";
import { MagicChips } from "./MagicChips.tsx";
import { ResultCard } from "./ResultCard.tsx";

type Item = { kind: "user"; text: string } | AgentEvent;

type Props = {
  preset: string;
  /** Live agent events for this project, in order (from SSE). */
  events: AgentEvent[];
  /** Cards from earlier turns. */
  history: Card[];
  onClose: () => void;
  send: (message: string) => Promise<unknown>;
  undo: (cardId: string) => Promise<Card>;
  approve: (cardId: string) => Promise<Card>;
};

function toolLine(name: string, input: unknown): string {
  const i = (input ?? {}) as Record<string, unknown>;
  const arg = i.file_path ?? i.command ?? i.pattern ?? i.path;
  return typeof arg === "string" ? `${name} ${arg}` : name;
}

/** Chat with the project's Claude Code agent; each turn ends in a result card. */
export function AgentDrawer({ preset, events, history, onClose, send, undo, approve }: Props) {
  const [sent, setSent] = useState<{ at: number; text: string }[]>([]);
  const [overrides, setOverrides] = useState<Record<string, Card>>({});
  const [draft, setDraft] = useState("");
  const [error, setError] = useState<string | null>(null);
  const end = useRef<HTMLDivElement>(null);

  // User messages are placed before the events that arrived after they were sent.
  const items: Item[] = [];
  let e = 0;
  for (const s of sent) {
    while (e < s.at) items.push(events[e++]!);
    items.push({ kind: "user", text: s.text });
  }
  while (e < events.length) items.push(events[e++]!);
  // A turn ends with its card (or an error); until then the agent is busy.
  const lastSent = sent.at(-1);
  const waiting =
    lastSent !== undefined && !events.slice(lastSent.at).some((ev) => ev.type === "card" || ev.type === "error");

  useEffect(() => {
    end.current?.scrollIntoView?.({ block: "end" });
  });

  async function submit(text: string) {
    const t = text.trim();
    if (!t || waiting) return;
    setError(null);
    const entry = { at: events.length, text: t };
    setSent((s) => [...s, entry]);
    setDraft("");
    try {
      await send(t);
    } catch (err) {
      // Refused (e.g. 409): the turn never started, so do not wait for its card.
      setSent((s) => s.filter((x) => x !== entry));
      setDraft(t);
      setError((err as Error).message);
    }
  }

  const act = (f: (id: string) => Promise<Card>, id: string) => () =>
    f(id).then(
      (c) => setOverrides((o) => ({ ...o, [c.id]: c })),
      (err: Error) => setError(err.message),
    );
  const card = (c: Card) => {
    const shown = overrides[c.id] ?? c;
    return <ResultCard key={c.id} card={shown} onApprove={act(approve, c.id)} onUndo={act(undo, c.id)} />;
  };

  return (
    <aside className="fixed inset-y-0 right-0 z-20 flex w-[28rem] max-w-full flex-col border-l border-base-300 bg-base-100 shadow-2xl">
      <header className="flex items-center justify-between border-b border-base-300 px-4 py-2">
        <h2 className="font-semibold">Agente</h2>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Cerrar">
          ✕
        </button>
      </header>
      <div className="flex-1 space-y-3 overflow-y-auto p-4">
        {history.map(card)}
        {items.map((it, i) => {
          const key = `${i}`;
          if ("kind" in it)
            return (
              <p key={key} className="chat-bubble chat-bubble-primary ml-auto w-fit max-w-[85%]">
                {it.text}
              </p>
            );
          if (it.type === "text")
            return (
              <p key={key} className="whitespace-pre-wrap">
                {it.text}
              </p>
            );
          if (it.type === "tool")
            return (
              <div key={key} className="badge badge-ghost badge-sm flex max-w-full justify-start truncate font-mono">
                {toolLine(it.name, it.input)}
              </div>
            );
          if (it.type === "error")
            return (
              <p key={key} className="text-error text-sm">
                {it.message}
              </p>
            );
          return card(it.card);
        })}
        {waiting && <span className="loading loading-dots loading-sm" />}
        <div ref={end} />
      </div>
      <footer className="space-y-2 border-t border-base-300 p-4">
        <MagicChips preset={preset} disabled={waiting} onPick={submit} />
        {error && <p className="text-error text-sm">{error}</p>}
        <form
          onSubmit={(ev) => {
            ev.preventDefault();
            void submit(draft);
          }}
          className="flex gap-2"
        >
          <input
            className="input input-sm flex-1"
            placeholder="Pídele un cambio al agente…"
            value={draft}
            onChange={(ev) => setDraft(ev.target.value)}
            // biome-ignore lint/a11y/noAutofocus: the drawer opens to type a message
            autoFocus
          />
          <button type="submit" className="btn btn-sm btn-primary" disabled={waiting || !draft.trim()}>
            Enviar
          </button>
        </form>
      </footer>
    </aside>
  );
}
