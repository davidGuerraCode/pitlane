import { useEffect, useState } from "react";
import { createProject, getProjects, importClip, type ProjectSummary, run } from "../api.ts";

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
      <h1 className="text-3xl font-bold">Pitlane</h1>
      <form onSubmit={create} className="card bg-base-200">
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
      <ul className="space-y-2">
        {list.map((p) => (
          <li key={p.id}>
            <a href={`/p/${encodeURIComponent(p.id)}`} className="card bg-base-200 hover:bg-base-300">
              <div className="card-body flex-row items-center justify-between py-4">
                <span className="font-semibold">{p.title}</span>
                <span className="badge badge-outline">{p.preset}</span>
              </div>
            </a>
          </li>
        ))}
      </ul>
    </main>
  );
}
