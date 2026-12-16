import type { Copy } from "@pitlane/pipeline";
import { useEffect, useState } from "react";
import { fileUrl, getCopy, openFolder } from "../api.ts";

const tags = (h: string[]) => h.map((t) => `#${t}`).join(" ");

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      className="btn btn-xs"
      onClick={() => navigator.clipboard.writeText(text).then(() => setDone(true))}
    >
      {done ? "Copiado" : "Copiar"}
    </button>
  );
}

/** The rendered reel: video, cover and ready-to-paste text per network. */
export function FinalPanel({
  id,
  outputs,
  version,
  tick,
}: {
  id: string;
  outputs: string[];
  /** Render time, so a new cover is not served from the browser cache. */
  version: string;
  tick: number;
}) {
  const [copy, setCopy] = useState<Copy | null>(null);
  useEffect(() => {
    void tick;
    getCopy(id).then(setCopy, () => setCopy(null));
  }, [id, tick]);
  const video = outputs.find((f) => f.endsWith(".mp4"));
  const cover = outputs.find((f) => f.endsWith(".jpg"));
  if (!video) return null;
  const networks = copy
    ? [
        ["Instagram Reels", `${copy.instagram.caption}\n\n${tags(copy.instagram.hashtags)}`.trim()],
        ["TikTok", `${copy.tiktok.caption}\n\n${tags(copy.tiktok.hashtags)}`.trim()],
        ["YouTube Shorts", `${copy.youtube.title}\n\n${copy.youtube.description}`.trim()],
      ]
    : [];
  return (
    <div className="space-y-3">
      <h3 className="section-label">Final</h3>
      <div className="grid grid-cols-2 gap-2">
        {/* biome-ignore lint/a11y/useMediaCaption: captions are burned in */}
        <video
          src={`${fileUrl(id, video)}?v=${version}`}
          controls
          className="w-full rounded-box"
          style={{ aspectRatio: "9 / 16" }}
        />
        {cover && <img src={`${fileUrl(id, cover)}?v=${version}`} alt="Portada" className="w-full rounded-box" />}
      </div>
      {networks.map(([name, text]) => (
        <div key={name} className="flex items-start gap-2 text-xs">
          <span className="w-28 shrink-0 font-semibold">{name}</span>
          <span className="line-clamp-2 flex-1 whitespace-pre-wrap opacity-70">{text}</span>
          <CopyButton text={text!} />
        </div>
      ))}
      <button type="button" className="btn btn-sm btn-ghost" onClick={() => openFolder(id)}>
        Abrir carpeta
      </button>
    </div>
  );
}
