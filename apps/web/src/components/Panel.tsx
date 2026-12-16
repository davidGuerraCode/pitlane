import type { ReactNode } from "react";

/** A bordered card for one block of the side columns (Copy, Final, Encuadre, Color…). */
export function Panel({ children }: { children: ReactNode }) {
  return (
    <div className="card border border-base-300 bg-base-200">
      <div className="card-body gap-3 p-4">{children}</div>
    </div>
  );
}
