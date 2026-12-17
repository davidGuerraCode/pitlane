/**
 * Background music on/off for this project. Unset follows the preset: rides have music, talking reels don't
 * (same rule as the audio stage's musicOn).
 */
export function MusicToggle({
  preset,
  music,
  save,
}: {
  preset: string;
  music: boolean | null;
  save: (s: { music: boolean }) => void;
}) {
  const on = music ?? preset === "rodada-con-musica";
  return (
    <label className="flex items-center justify-between gap-3 text-sm">
      <span className="flex flex-col">
        <span>Música de fondo</span>
        <span className="text-xs text-base-content/50">
          {music === null ? "según el preset" : "elegido para este video"} · la del Brand Kit
        </span>
      </span>
      <input
        type="checkbox"
        className="toggle toggle-primary toggle-sm"
        aria-label="Música de fondo"
        checked={on}
        onChange={() => save({ music: !on })}
      />
    </label>
  );
}
