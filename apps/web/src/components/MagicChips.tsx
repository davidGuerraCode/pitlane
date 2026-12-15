const CHIPS: Record<string, string[]> = {
  "reel-hablado": [
    "Quita muletillas que queden",
    "Subtítulos más grandes",
    "Resalta las marcas y lugares",
    "Hazlo más corto (≤ 60 s)",
  ],
  "rodada-con-musica": ["Más música", "Menos viento", "Más sonido de moto"],
};

/** One-click prompts for the common asks of each preset. */
export function MagicChips({
  preset,
  disabled,
  onPick,
}: {
  preset: string;
  disabled: boolean;
  onPick: (p: string) => void;
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {(CHIPS[preset] ?? []).map((c) => (
        <button key={c} type="button" className="btn btn-xs btn-outline" disabled={disabled} onClick={() => onPick(c)}>
          {c}
        </button>
      ))}
    </div>
  );
}
