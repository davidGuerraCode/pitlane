// biome-ignore-all lint/suspicious/noArrayIndexKey: rendered text, rebuilt whole on every change; no item state
import type { ReactNode } from "react";

/** Inline **bold**. */
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*)/g)
    .map((part, i) =>
      part.startsWith("**") && part.endsWith("**") ? <strong key={i}>{part.slice(2, -2)}</strong> : part,
    );
}

const cells = (row: string) =>
  row
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

/** The Markdown the idea skill writes: headings, paragraphs, lists and tables. */
export function Markdown({ text }: { text: string }) {
  const blocks = text.split(/\n{2,}/);
  return (
    <div className="space-y-3 text-sm">
      {blocks.map((block, i) => {
        const lines = block.split("\n").filter((l) => l.trim());
        const first = lines[0] ?? "";
        const heading = /^(#{1,3})\s+(.*)$/.exec(first);
        if (heading && lines.length === 1) {
          const size = ["text-xl", "text-lg", "text-base"][heading[1]!.length - 1];
          return (
            <p key={i} className={`${size} font-bold`}>
              {inline(heading[2]!)}
            </p>
          );
        }
        if (lines.every((l) => l.trim().startsWith("|"))) {
          const rows = lines.filter((l) => !/^\s*\|[\s:|-]+\|\s*$/.test(l)).map(cells);
          const [head = [], ...body] = rows;
          return (
            <div key={i} className="overflow-x-auto">
              <table className="table table-xs">
                <thead>
                  <tr>
                    {head.map((c, j) => (
                      <th key={j}>{inline(c)}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {body.map((r, k) => (
                    <tr key={k}>
                      {r.map((c, j) => (
                        <td key={j}>{inline(c)}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (lines.every((l) => /^\s*([-*]|\d+\.)\s/.test(l))) {
          return (
            <ul key={i} className="list-disc pl-5">
              {lines.map((l, j) => (
                <li key={j}>{inline(l.replace(/^\s*([-*]|\d+\.)\s/, ""))}</li>
              ))}
            </ul>
          );
        }
        return (
          <p key={i} className="whitespace-pre-wrap">
            {lines.map((l, j) => (
              <span key={j}>
                {j > 0 && <br />}
                {inline(l.replace(/^#{1,3}\s+/, ""))}
              </span>
            ))}
          </p>
        );
      })}
    </div>
  );
}
