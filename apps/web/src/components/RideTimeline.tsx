import { useEffect, useRef, useState } from "react";
import type { Settings } from "../api.ts";

type Wind = "off" | "low" | "high";
const DEBOUNCE_MS = 500;

/** Ride editing: waveform, wind reduction and the music/engine balance (null = Brand Kit default). */
export function RideTimeline({
  waveformUrl,
  wind,
  musicBalanceDb,
  onChange,
}: {
  waveformUrl: string;
  wind: Wind;
  musicBalanceDb: number | null;
  onChange: (s: Settings) => void;
}) {
  const [balance, setBalance] = useState(musicBalanceDb ?? 0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!timer.current) setBalance(musicBalanceDb ?? 0);
  }, [musicBalanceDb]);

  function slide(v: number) {
    setBalance(v);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      timer.current = null;
      onChange({ musicBalanceDb: v });
    }, DEBOUNCE_MS);
  }

  return (
    <div className="space-y-4">
      <img src={waveformUrl} alt="Forma de onda del audio de la rodada" className="w-full rounded-box bg-base-200" />
      <div className="flex flex-wrap items-end gap-6">
        <label className="flex flex-col gap-1">
          <span className="text-xs opacity-70">Reducción de viento</span>
          <select
            className="select select-sm"
            aria-label="Reducción de viento"
            value={wind}
            onChange={(e) => onChange({ wind: e.target.value as Wind })}
          >
            <option value="off">Sin reducir</option>
            <option value="low">Suave</option>
            <option value="high">Fuerte</option>
          </select>
        </label>
        <label className="flex min-w-64 flex-1 flex-col gap-1">
          <span className="flex justify-between text-xs opacity-70">
            <span>Música ↔ Moto</span>
            <span className="font-mono">
              {balance > 0 ? "+" : ""}
              {balance} dB{musicBalanceDb === null ? " (Brand Kit)" : ""}
            </span>
          </span>
          <input
            type="range"
            className="range range-sm range-primary"
            aria-label="Música ↔ Moto"
            min={-12}
            max={12}
            step={1}
            value={balance}
            onChange={(e) => slide(Number(e.target.value))}
          />
        </label>
      </div>
    </div>
  );
}
