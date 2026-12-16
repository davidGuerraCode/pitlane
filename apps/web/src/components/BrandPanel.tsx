import type { CaptionStyle } from "@pitlane/pipeline";
import { useCallback, useEffect, useState } from "react";
import { addBrandFile, type BrandPatch, type BrandView, getBrand, patchBrand, patchCaptionStyle } from "../api.ts";

/**
 * Brand Kit (shared by every project). A change only marks stages stale in the rail; the user decides when to
 * re-run, because it affects all projects.
 */
export function BrandPanel({ onChanged }: { onChanged: () => void }) {
  const [view, setView] = useState<BrandView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [word, setWord] = useState("");

  const load = useCallback(() => {
    getBrand().then(setView, (e: Error) => setError(e.message));
  }, []);
  useEffect(load, [load]);

  const save = (f: () => Promise<unknown>) => {
    setError(null);
    f().then(
      () => {
        load();
        onChanged();
      },
      (e: Error) => setError(e.message),
    );
  };
  const brand = (b: BrandPatch) => save(() => patchBrand(b));
  const style = (s: Partial<CaptionStyle>) => save(() => patchCaptionStyle(s));

  if (!view) return error ? <p className="text-error text-sm">{error}</p> : <span className="loading loading-dots" />;
  const { vocabulary } = view.brand;

  return (
    <div className="space-y-4 text-sm">
      <h2 className="text-lg font-bold">Brand Kit</h2>
      {error && <p className="text-error">{error}</p>}

      <section className="space-y-3 rounded-box border border-base-300 bg-base-200 p-4">
        <h3 className="section-label">Vocabulario</h3>
        <div className="flex flex-wrap gap-1">
          {vocabulary.map((w) => (
            <span key={w} className="badge badge-outline gap-1">
              {w}
              <button
                type="button"
                aria-label={`quitar ${w}`}
                onClick={() => brand({ vocabulary: vocabulary.filter((v) => v !== w) })}
              >
                ×
              </button>
            </span>
          ))}
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const w = word.trim();
            if (w && !vocabulary.includes(w)) brand({ vocabulary: [...vocabulary, w] });
            setWord("");
          }}
        >
          <input
            className="input input-sm w-full"
            placeholder="Marca, modelo o lugar + Enter"
            value={word}
            onChange={(e) => setWord(e.target.value)}
          />
        </form>
      </section>

      <section className="space-y-3 rounded-box border border-base-300 bg-base-200 p-4">
        <h3 className="section-label">Subtítulos</h3>
        <NumberField
          label="Tamaño"
          value={view.captionStyle.fontSize}
          min={20}
          max={200}
          onSave={(v) => style({ fontSize: v })}
        />
        <NumberField
          label="Distancia al borde inferior"
          value={view.captionStyle.bottomOffset}
          min={0}
          max={1200}
          onSave={(v) => style({ bottomOffset: v })}
        />
        <div className="flex gap-3">
          {(["color", "highlightColor", "strokeColor"] as const).map((k) => (
            <label key={k} className="flex flex-col items-center gap-1 text-xs">
              <input
                type="color"
                value={view.captionStyle[k]}
                onChange={(e) => style({ [k]: e.target.value })}
                aria-label={k}
              />
              {{ color: "Texto", highlightColor: "Resaltado", strokeColor: "Borde" }[k]}
            </label>
          ))}
        </div>
        <FileSelect
          label="Fuente"
          kind="font"
          value={view.captionStyle.fontFile || null}
          options={view.files.fonts}
          onPick={(f) => style({ fontFile: f ?? "" })}
          onAdded={(f) => style({ fontFile: f })}
          onError={setError}
        />
      </section>

      <section className="space-y-3 rounded-box border border-base-300 bg-base-200 p-4">
        <h3 className="section-label">Color y música</h3>
        <FileSelect
          label="LUT creativo"
          kind="lut"
          value={view.brand.creativeLut}
          options={view.files.luts}
          onPick={(f) => brand({ creativeLut: f })}
          onAdded={(f) => brand({ creativeLut: f })}
          onError={setError}
        />
        <FileSelect
          label="Música por defecto"
          kind="music"
          value={view.brand.music.default}
          options={view.files.music}
          onPick={(f) => brand({ music: { default: f } })}
          onAdded={(f) => brand({ music: { default: f } })}
          onError={setError}
        />
      </section>
      <p className="text-xs text-base-content/50">
        Los cambios marcan etapas desactualizadas; pulsa Re-procesar cuando quieras.
      </p>
    </div>
  );
}

function NumberField(props: { label: string; value: number; min: number; max: number; onSave: (v: number) => void }) {
  const [v, setV] = useState(String(props.value));
  useEffect(() => setV(String(props.value)), [props.value]);
  const commit = () => {
    const n = Number(v);
    if (Number.isFinite(n) && n !== props.value && n >= props.min && n <= props.max) props.onSave(n);
    else setV(String(props.value));
  };
  return (
    <label className="flex items-center justify-between gap-2">
      <span>{props.label}</span>
      <input
        type="number"
        className="input input-sm w-24"
        value={v}
        min={props.min}
        max={props.max}
        onChange={(e) => setV(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
    </label>
  );
}

function FileSelect(props: {
  label: string;
  kind: "lut" | "music" | "font";
  value: string | null;
  options: string[];
  onPick: (f: string | null) => void;
  onAdded: (f: string) => void;
  onError: (e: string) => void;
}) {
  const [adding, setAdding] = useState(false);
  const [path, setPath] = useState("");
  return (
    <div className="space-y-1">
      <label className="flex flex-col gap-1">
        <span>{props.label}</span>
        <select
          className="select select-sm w-full"
          value={props.value ?? ""}
          onChange={(e) => (e.target.value === "+" ? setAdding(true) : props.onPick(e.target.value || null))}
        >
          <option value="">ninguno</option>
          {props.options.map((o) => (
            <option key={o} value={o}>
              {o.split("/").pop()}
            </option>
          ))}
          <option value="+">añadir desde archivo…</option>
        </select>
      </label>
      {adding && (
        <form
          className="flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            addBrandFile(props.kind, path.trim()).then(
              ({ file }) => {
                setAdding(false);
                setPath("");
                props.onAdded(file);
              },
              (err: Error) => props.onError(err.message),
            );
          }}
        >
          <input
            className="input input-xs flex-1 font-mono"
            placeholder="/Users/tu/Downloads/archivo"
            value={path}
            onChange={(e) => setPath(e.target.value)}
          />
          <button type="submit" className="btn btn-xs" disabled={!path.trim()}>
            Añadir
          </button>
        </form>
      )}
    </div>
  );
}
