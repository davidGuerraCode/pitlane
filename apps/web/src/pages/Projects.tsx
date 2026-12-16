import { useEffect, useState } from "react";
import { createProject, getProjects, importClip, type ProjectSummary, run } from "../api.ts";
import { EmptyState } from "../components/EmptyState.tsx";
import { Logo } from "../components/Logo.tsx";

const PRESETS = [
  ["reel-hablado", "Reel hablado"],
  ["rodada-con-musica", "Rodada con música"],
] as const;

export function Projects() {
  const [list, setList] = useState<ProjectSummary[]>([]);
  const [title, setTitle] = useState("");
  const [preset, setPreset] = useState<string>("reel-hablado");
  const [clip, setClip] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlyIdeas, setOnlyIdeas] = useState(false);
  const ids = new Set(list.map((p) => p.id));
  // Clips and historia reels sit under their parent; one whose parent is gone stays at the top level.
  const children = new Map<string, ProjectSummary[]>();
  for (const p of list) {
    if (p.clip && ids.has(p.clip.parentId))
      children.set(p.clip.parentId, [...(children.get(p.clip.parentId) ?? []), p]);
  }
  const parents = list.filter((p) => !(p.clip && ids.has(p.clip.parentId)) && (!onlyIdeas || !p.hasVideo));

  useEffect(() => {
    getProjects().then(setList, (e: Error) => setError(e.message));
  }, []);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { id } = await createProject(title, preset);
      if (clip.trim()) {
        await importClip(id, clip.trim());
        await run(id);
      }
      location.assign(`/p/${encodeURIComponent(id)}`);
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-3xl space-y-8 p-8">
      <header className="flex items-baseline gap-3">
        <h1 className="text-3xl">
          <Logo />
        </h1>
        <span className="text-sm text-base-content/60">tus reels, de la rodada al post</span>
      </header>
      <form onSubmit={create} className="card border border-base-300 bg-base-200">
        <div className="card-body gap-3">
          <h2 className="card-title">Nuevo proyecto</h2>
          <input
            className="input w-full"
            placeholder="Título (p. ej. Ruta a Navacerrada)"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
          />
          <select className="select w-full" value={preset} onChange={(e) => setPreset(e.target.value)}>
            {PRESETS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
          <input
            className="input w-full font-mono text-xs"
            placeholder="Ruta del video en tu Mac (opcional), p. ej. /Users/tu/Downloads/clip.mov"
            value={clip}
            onChange={(e) => setClip(e.target.value)}
          />
          {error && <p className="text-error text-sm">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy || !title.trim()}>
            {busy ? <span className="loading loading-spinner loading-sm" /> : "Crear"}
          </button>
        </div>
      </form>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="toggle toggle-sm"
          checked={onlyIdeas}
          onChange={(e) => setOnlyIdeas(e.target.checked)}
        />
        Solo ideas
      </label>
      <ul className="space-y-2">
        {parents.map((p) => (
          <li key={p.id} className="space-y-1">
            <a
              href={`/p/${encodeURIComponent(p.id)}`}
              className="card border border-base-300 bg-base-200 transition-colors hover:border-primary/50"
            >
              <div className="card-body flex-row items-center justify-between py-4">
                <span className="font-semibold">{p.title}</span>
                <span className="flex gap-2">
                  {!p.hasVideo && <span className="badge badge-ghost">idea</span>}
                  <span className="badge badge-soft">{PRESETS.find(([v]) => v === p.preset)?.[1] ?? p.preset}</span>
                </span>
              </div>
            </a>
            {(children.get(p.id) ?? []).map((c) => (
              <a
                key={c.id}
                href={`/p/${encodeURIComponent(c.id)}`}
                className="card ml-8 border border-base-300 bg-base-200/60 transition-colors hover:border-primary/50"
              >
                <div className="card-body gap-0 py-2">
                  <span className="text-sm font-semibold">
                    {c.clip?.kind === "historia" ? "Historia: " : ""}
                    {c.clip?.title ?? c.title}
                  </span>
                  <span className="text-xs opacity-60">{c.clip?.hook}</span>
                </div>
              </a>
            ))}
          </li>
        ))}
      </ul>
      {parents.length === 0 && (
        <EmptyState icon="▶" title="Aún no hay proyectos. Crea uno arriba con la ruta de tu video." />
      )}
    </main>
  );
}
