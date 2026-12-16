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

function badge(s: StageView): { icon: string; cls: string; note: string | null } {
  if (s.status === "running") return { icon: "", cls: "badge-info", note: null };
  if (s.status === "failed") return { icon: "✗", cls: "badge-error", note: null };
  if (s.status === "pending") return { icon: "·", cls: "badge-ghost", note: null };
  if (!s.current) return { icon: "!", cls: "badge-warning", note: "desactualizada" };
  if (s.status === "skipped") return { icon: "↷", cls: "badge-ghost", note: null };
  return { icon: "✓", cls: "badge-success", note: null };
}

/** Compact strip of pipeline stages: state, staleness and a per-stage re-run. */
export function StageRail({ status, onRun }: { status: StageView[]; onRun: (stage: string) => void }) {
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {status.map((s) => {
        const b = badge(s);
        const title = [s.skipReason, s.error].filter(Boolean).join(" — ") || s.status;
        return (
          <li key={s.name} data-testid={`stage-${s.name}`} title={title} className="flex items-center gap-1">
            <span className={`badge badge-sm ${b.cls} gap-1`}>
              {s.status === "running" ? <span className="loading loading-spinner loading-xs" /> : b.icon}
              {LABELS[s.name as StageName] ?? s.name}
              {b.note && <span className="text-[10px] opacity-80">{b.note}</span>}
            </span>
            <button
              type="button"
              className="btn btn-ghost btn-xs px-1"
              aria-label={`re-ejecutar ${s.name}`}
              onClick={() => onRun(s.name)}
            >
              ↻
            </button>
          </li>
        );
      })}
    </ol>
  );
}
