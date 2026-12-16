/** Two-tone wordmark: "Pit" in the text colour, "lane" in the accent. */
export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`font-bold tracking-tight ${className}`}>
      Pit<span className="text-primary">lane</span>
    </span>
  );
}
