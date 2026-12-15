import type { Captions, Edits, Transcript, Word } from "@pitlane/pipeline";
import { useEffect, useRef, useState } from "react";
import { captionSourceKeys, rangeForSelection, toggleCut, type WordState, wordStates } from "../model/transcript.ts";

type Props = {
  words: Word[];
  cuts: Parameters<typeof wordStates>[1];
  edits: Edits;
  captions: Captions | null;
  dropped: Transcript["dropped"];
  save: (edits: Edits) => Promise<unknown>;
};

const STYLE: Record<WordState, string> = {
  kept: "",
  restored: "underline decoration-success decoration-2",
  "auto-cut": "line-through opacity-40",
  "manual-cut": "line-through text-error opacity-70",
};
const SAVE_DELAY_MS = 600;

/** Transcript as the editor: delete words to cut the video, click a struck span to bring it back. */
export function TranscriptEditor({ words, cuts, edits: saved, captions, dropped, save }: Props) {
  const [edits, setEdits] = useState(saved);
  const [anchor, setAnchor] = useState<number | null>(null);
  const [focus, setFocus] = useState<number | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Local edits not yet confirmed by the server (debouncing or PUT in flight): project refreshes started
  // before the PUT carry older edits and must not replace them.
  const unsaved = useRef(0);

  useEffect(() => {
    if (unsaved.current === 0) setEdits(saved);
  }, [saved]);

  function change(next: Edits) {
    setEdits(next);
    if (timer.current) clearTimeout(timer.current);
    else unsaved.current++;
    timer.current = setTimeout(() => {
      timer.current = null;
      save(next)
        .catch(() => {})
        .finally(() => {
          unsaved.current--;
        });
    }, SAVE_DELAY_MS);
  }

  const states = wordStates(words, cuts, edits);
  const selected = (i: number) =>
    anchor !== null && focus !== null && i >= Math.min(anchor, focus) && i <= Math.max(anchor, focus);

  function clickWord(i: number, shift: boolean) {
    const state = states[i]!.state;
    if (!shift && (state === "auto-cut" || state === "manual-cut")) {
      // Bring back the whole contiguous run of words cut the same way.
      let a = i;
      let b = i;
      while (a > 0 && states[a - 1]!.state === state) a--;
      while (b < states.length - 1 && states[b + 1]!.state === state) b++;
      change(toggleCut(edits, rangeForSelection(words, a, b), false));
      setAnchor(null);
      setFocus(null);
      return;
    }
    if (shift && anchor !== null) setFocus(i);
    else {
      setAnchor(i);
      setFocus(i);
    }
  }

  function onKeyDown(e: React.KeyboardEvent) {
    if ((e.key === "Backspace" || e.key === "Delete") && anchor !== null && focus !== null) {
      e.preventDefault();
      change(toggleCut(edits, rangeForSelection(words, anchor, focus), true));
      setAnchor(null);
      setFocus(null);
    }
    if (e.key === "Escape") {
      setAnchor(null);
      setFocus(null);
    }
  }

  const sourceKeys = captionSourceKeys(words, cuts);
  function setCaptionText(sourceMs: number, text: string) {
    const others = edits.captionText.filter((c) => c.sourceMs !== sourceMs);
    change({ ...edits, captionText: [...others, { sourceMs, text }] });
  }

  return (
    <div className="space-y-6">
      <p className="text-xs opacity-60">
        Selecciona palabras (clic y Mayús+clic) y pulsa Borrar para cortarlas. Clic en un texto tachado para
        recuperarlo.
      </p>
      {/* biome-ignore lint/a11y/useSemanticElements: word-level editing surface, not a form field */}
      <div
        role="textbox"
        aria-label="Transcripción"
        aria-multiline="true"
        tabIndex={0}
        onKeyDown={onKeyDown}
        className="rounded-box bg-base-200 p-4 text-lg leading-loose outline-none focus:ring-2 focus:ring-primary"
      >
        {states.map(({ word, state }, i) => (
          <span key={`${word.start}-${word.end}-${word.text}`}>
            {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard handled on the textbox */}
            {/* biome-ignore lint/a11y/noStaticElementInteractions: word tokens */}
            <span
              onClick={(e) => clickWord(i, e.shiftKey)}
              title={`${word.start.toFixed(2)} s`}
              className={`cursor-pointer rounded px-0.5 ${STYLE[state]} ${selected(i) ? "bg-primary text-primary-content" : ""}`}
            >
              {word.text}
            </span>{" "}
          </span>
        ))}
        {dropped.map((d) => (
          <span key={`d-${d.start}`} data-dropped className="badge badge-ghost mx-1 opacity-60" title={d.reason}>
            descartado (Whisper): {d.text}
          </span>
        ))}
      </div>
      {captions && captions.captions.length > 0 && (
        <details className="collapse-arrow collapse bg-base-200">
          <summary className="collapse-title font-semibold">Texto de los subtítulos</summary>
          <div className="collapse-content grid gap-1">
            {captions.captions.map((c, i) => {
              const key = sourceKeys[i];
              if (key === undefined) return null; // captions.json is from an older cut; the next run realigns it
              const override = edits.captionText.find((t) => t.sourceMs === key);
              return (
                <label key={c.startMs} className="flex items-center gap-2">
                  <span className="w-14 text-right font-mono text-xs opacity-60">{(c.startMs / 1000).toFixed(1)}s</span>
                  <input
                    className="input input-sm w-full"
                    aria-label={`subtítulo ${(c.startMs / 1000).toFixed(1)} s`}
                    value={override?.text ?? c.text}
                    onChange={(e) => setCaptionText(key, e.target.value)}
                  />
                </label>
              );
            })}
          </div>
        </details>
      )}
    </div>
  );
}
