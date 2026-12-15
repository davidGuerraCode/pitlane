import { LivePreview, totalFrames } from "@pitlane/render/player";
import { Player } from "@remotion/player";
import { useState } from "react";
import { approve, fileUrl, openFolder, type ProjectView, render, restoreSnapshot, run } from "../api.ts";

/** "En vivo": instant player on the proxy. "Preview vN": the real encoded preview and the review actions. */
export function PreviewPane({ id, project }: { id: string; project: ProjectView }) {
  const review = project.state.review;
  const [tab, setTab] = useState<"live" | "review">("live");
  const [error, setError] = useState<string | null>(null);
  const act = (f: () => Promise<unknown>) => () => {
    setError(null);
    f().catch((e: Error) => setError(e.message));
  };
  const media = project.media;
  const keep = project.cuts?.keep ?? (media ? [{ start: 0, end: media.durationSec }] : []);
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
            <Player
              component={LivePreview}
              inputProps={{
                proxyUrl: fileUrl(id, media.proxy),
                keep,
                fps,
                captions: project.captions,
                fontDataUrl: null,
              }}
              durationInFrames={totalFrames(keep, fps)}
              fps={fps}
              compositionWidth={1080}
              compositionHeight={1920}
              style={{ width: "100%", aspectRatio: "9 / 16" }}
              controls
              acknowledgeRemotionLicense
            />
            <p className="mt-1 text-xs opacity-60">Vista rápida del proxy: sin LUT ni mezcla final.</p>
          </div>
        ) : (
          <p className="text-sm opacity-60">Importa un clip y espera a la ingesta para ver la vista previa.</p>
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
