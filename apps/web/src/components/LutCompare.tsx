/** Before/after of the colour grade on the clip's thumbnail (left: original, right: with LUT). */
export function LutCompare({ compareUrl, skipReason }: { compareUrl: string; skipReason: string | null }) {
  if (skipReason) return <p className="text-xs text-base-content/50">Color: {skipReason}</p>;
  return (
    <figure className="relative">
      <img src={compareUrl} alt="Original a la izquierda, con LUT a la derecha" className="w-full rounded-box" />
      <div className="absolute inset-y-0 left-1/2 w-px bg-primary" />
      <figcaption className="mt-1 flex justify-between text-xs opacity-70">
        <span>Original</span>
        <span>Con LUT</span>
      </figcaption>
    </figure>
  );
}
