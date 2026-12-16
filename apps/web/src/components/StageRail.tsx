import type { StageName, StageView } from "@pitlane/pipeline";

// Every stage needs a Spanish label: typed by stage name so a new stage cannot ship unlabeled.
const LABELS: Record<StageName, string> = {
  ingest: "Ingesta",
  transcribe: "Transcripción",
  highlights: "Momentos",
  "cut-silences": "Cortes",
  reframe: "Encuadre",
  color: "Color",
  captions: "Subtítulos",
  audio: "Audio",
  preview: "Preview",
  render: "Render",
};

type Look = { dot: string; label: string | null; dim: boolean };

function look(s: StageView): Look {
  if (s.status === "running") return { dot: "", label: "en curso", dim: false };
  if (s.status === "failed") return { dot: "bg-error", label: "falló", dim: false };
  if (s.status === "pending") return { dot: "bg-base-content/30", label: null, dim: true };
  if (!s.current) return { dot: "bg-warning", label: "desactualizada", dim: false };
  if (s.status === "skipped") return { dot: "bg-base-content/30", label: "omitida", dim: true };
  return { dot: "bg-success", label: null, dim: false };
}

/** Stages that a plain re-run would bring up to date. Pending ones wait on something else (e.g. approval). */
const needsRun = (s: StageView) => s.status === "failed" || (s.status !== "pending" && !s.current);

/** Compact strip of pipeline stages: a coloured dot per state, a per-stage re-run on hover, one Re-procesar. */
export function StageRail({
  status,
  onRun,
  onRunAll,
}: {
  status: StageView[];
  onRun: (stage: string) => void;
  onRunAll: () => void;
}) {
  return (
    <div className="flex min-w-0 items-center gap-2">
      <ol className="flex flex-wrap items-center gap-1">
        {status.map((s) => {
          const l = look(s);
          const title = [l.label, s.skipReason, s.error].filter(Boolean).join(" — ") || "lista";
          return (
            <li key={s.name} data-testid={`stage-${s.name}`} title={title} className="group flex items-center">
              <span
                className={`badge badge-sm gap-1.5 border-base-300 bg-base-200 ${l.dim ? "text-base-content/50" : ""} ${s.status === "failed" ? "border-error/60" : ""}`}
              >
                {s.status === "running" ? (
                  <span className="loading loading-spinner loading-xs text-info" />
                ) : (
                  <span className={`size-1.5 rounded-full ${l.dot}`} />
                )}
                {LABELS[s.name as StageName] ?? s.name}
                {l.label === "desactualizada" && <span className="text-[10px] text-warning">{l.label}</span>}
              </span>
              <button
                type="button"
                className="btn btn-ghost btn-xs px-1 opacity-0 transition-opacity group-hover:opacity-70 focus-visible:opacity-100"
                aria-label={`re-ejecutar ${s.name}`}
                onClick={() => onRun(s.name)}
              >
                ↻
              </button>
            </li>
          );
        })}
      </ol>
      {status.some(needsRun) && (
        <button type="button" className="btn btn-xs btn-soft btn-warning" onClick={onRunAll}>
          Re-procesar
        </button>
      )}
    </div>
  );
}
