import type { ResultCard as Card } from "../api.ts";

const RUN: Record<Card["run"], [string, string]> = {
  ok: ["badge-success", "re-procesado"],
  failed: ["badge-error", "falló al re-procesar"],
  none: ["badge-ghost", "sin cambios"],
};

/** What one agent turn changed, with Aprobar / Deshacer. */
export function ResultCard({ card, onApprove, onUndo }: { card: Card; onApprove: () => void; onUndo: () => void }) {
  const [cls, label] = RUN[card.run];
  const failed = card.run === "failed";
  return (
    <div className={`card card-sm border ${failed ? "border-error" : "border-base-300"} bg-base-200`}>
      <div className="card-body gap-2">
        {card.summary && <p className="whitespace-pre-wrap">{card.summary}</p>}
        <div className="flex flex-wrap items-center gap-1">
          {card.changed.map((f) => (
            <span key={f} className="badge badge-sm badge-outline font-mono">
              {f}
            </span>
          ))}
          <span className={`badge badge-sm ${cls}`}>{label}</span>
        </div>
        {card.error && <pre className="whitespace-pre-wrap text-xs text-error">{card.error}</pre>}
        {card.status === "pending" && card.changed.length > 0 ? (
          <div className="card-actions justify-end">
            <button type="button" className={`btn btn-sm ${failed ? "btn-ghost" : "btn-primary"}`} onClick={onApprove}>
              Aprobar
            </button>
            <button type="button" className={`btn btn-sm ${failed ? "btn-error" : "btn-ghost"}`} onClick={onUndo}>
              Deshacer
            </button>
          </div>
        ) : (
          card.status !== "pending" && (
            <span className="text-xs opacity-60">{card.status === "undone" ? "deshecho" : "aprobado"}</span>
          )
        )}
      </div>
    </div>
  );
}
