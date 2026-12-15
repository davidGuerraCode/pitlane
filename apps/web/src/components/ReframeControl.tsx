import type { Edits } from "@pitlane/pipeline";
import { useEffect, useRef, useState } from "react";

const DEBOUNCE_MS = 500;

/** "Encuadre": shift the 9:16 window left or right of the face (or of the center). */
export function ReframeControl({
  mode,
  edits,
  save,
  onPreview,
}: {
  /** Reframe result: follows a face, centered, or not run yet. */
  mode: "face" | "center" | null;
  edits: Edits;
  save: (e: Edits) => Promise<unknown>;
  /** Moves the live preview right away, before the debounced save. */
  onPreview: (offsetX: number) => void;
}) {
  const [percent, setPercent] = useState(Math.round((edits.reframe?.offsetX ?? 0) * 100));
  const [error, setError] = useState<string | null>(null);
  // Save on top of the latest edits, not the ones from the first slider move.
  const latest = useRef(edits);
  latest.current = edits;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  function change(value: number) {
    setPercent(value);
    onPreview(value / 100);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      setError(null);
      save({ ...latest.current, reframe: { offsetX: value / 100 } }).catch((e: Error) => setError(e.message));
    }, DEBOUNCE_MS);
  }

  return (
    <div className="space-y-1">
      <div className="flex items-center gap-2 text-sm">
        <label htmlFor="reframe-offset">Encuadre</label>
        {mode && (
          <span className={`badge badge-sm ${mode === "face" ? "badge-success" : "badge-ghost"}`}>
            {mode === "face" ? "sigue la cara" : "centrado"}
          </span>
        )}
        <span className="ml-auto font-mono text-xs opacity-70">
          {percent > 0 ? "+" : ""}
          {percent} %
        </span>
      </div>
      <input
        id="reframe-offset"
        type="range"
        min={-50}
        max={50}
        step={1}
        value={percent}
        onChange={(e) => change(Number(e.target.value))}
        className="range range-xs w-full"
      />
      {error && <p className="text-xs text-error">{error}</p>}
    </div>
  );
}
