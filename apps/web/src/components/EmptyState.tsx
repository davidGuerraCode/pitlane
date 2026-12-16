import type { ReactNode } from "react";

/** A centred empty panel: a glyph, one line on what goes here, and the action that fills it. */
export function EmptyState({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-3 rounded-box border border-dashed border-base-300 px-6 py-12 text-center">
      <span
        aria-hidden="true"
        className="grid size-10 place-items-center rounded-full bg-base-200 text-lg text-primary"
      >
        {icon}
      </span>
      <p className="max-w-sm text-sm text-base-content/70">{title}</p>
      {children}
    </div>
  );
}
