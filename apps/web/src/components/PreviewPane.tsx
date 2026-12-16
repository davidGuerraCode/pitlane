import { lazy, Suspense, useState } from "react";
import { approve, fileUrl, openFolder, type ProjectView, render, restoreSnapshot, run } from "../api.ts";
import { EmptyState } from "./EmptyState.tsx";

const LivePlayer = lazy(() => import("./LivePlayer.tsx"));

/** "En vivo": instant player on the proxy. "Preview vN": the real encoded preview and the review actions. */
export function PreviewPane({
  id,
  project,
  onChanged,
}: {
  id: string;
  project: ProjectView;
  /** Reload the project: approve/restore change state without a live runner event. */
  onChanged: () => void;
}) {
  const review = project.state.review;
  const [tab, setTab] = useState<"live" | "review">("live");
  const [error, setError] = useState<string | null>(null);
  const act = (f: () => Promise<unknown>) => () => {
    setError(null);
    f().then(onChanged, (e: Error) => setError(e.message));
  };
  const media = project.media;
  const keep = project.keep ?? [];
  const fps = media ? Math.round(media.fps) || 30 : 30;

  return (
    <div className="space-y-3">
      <div role="tablist" className="tabs tabs-box tabs-sm">
        <button
          type="button"
          role="tab"
          className={`tab ${tab === "live" ? "tab-active" : ""}`}
          onClick={() => setTab("live")}
        >
          En vivo
        </button>
        <button
          type="button"
          role="tab"
          className={`tab ${tab === "review" ? "tab-active" : ""}`}
          onClick={() => setTab("review")}
        >
          {review ? `Preview v${review.version}` : "Preview"}
        </button>
      </div>

      {tab === "live" &&
        (media ? (
          <div>
            <Suspense fallback={<div className="skeleton w-full" style={{ aspectRatio: "9 / 16" }} />}>
              <LivePlayer
                proxyUrl={fileUrl(id, media.proxy)}
                keep={keep}
                fps={fps}
                captions={project.captions}
                fontDataUrl={null}
                crop={{
                  keyframes: project.reframe?.keyframes ?? [],
                  // Older edits.json files have no reframe block.
                  offsetX: project.edits?.reframe?.offsetX ?? 0,
                  aspect: media.width / media.height,
                }}
              />
            </Suspense>
            <p className="mt-1 text-xs opacity-60">Vista rápida del proxy: sin LUT ni mezcla final.</p>
          </div>
        ) : (
          <EmptyState icon="▶" title="Importa un clip y espera a la ingesta para ver la vista previa." />
        ))}

      {tab === "review" && (
        <div className="space-y-2">
          {review ? (
            // biome-ignore lint/a11y/useMediaCaption: reel preview; captions are burned in
            <video
              src={fileUrl(id, review.file)}
              controls
              className="w-full rounded-box"
              style={{ aspectRatio: "9 / 16" }}
            />
          ) : (
            <p className="text-sm opacity-60">Aún no hay preview.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn btn-sm" onClick={act(() => run(id, {}))}>
              Generar preview
            </button>
            {review && !review.approved && (
              <button type="button" className="btn btn-sm btn-primary" onClick={act(() => approve(id))}>
                Aprobar
              </button>
            )}
            {review?.approved && (
              <button type="button" className="btn btn-sm btn-primary" onClick={act(() => render(id))}>
                Render final
              </button>
            )}
            {review?.snapshot && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={act(() => restoreSnapshot(id, review.snapshot!))}
              >
                Volver a v{review.version}
              </button>
            )}
            <button type="button" className="btn btn-sm btn-ghost" onClick={act(() => openFolder(id))}>
              Abrir carpeta
            </button>
          </div>
          {error && <p className="text-sm text-error">{error}</p>}
        </div>
      )}
    </div>
  );
}
