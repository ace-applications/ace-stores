/** Fallback cover for an app with no uploaded art: a monogram tile on the
 *  matte panel — no repeated app name, no fake imagery. */

function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "A";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export function AppMonogram({ name, className }: { name: string; className?: string }) {
  return (
    <div
      className={`flex items-center justify-center bg-panel2 ${className ?? ""}`}
      aria-hidden="true"
    >
      <span className="flex aspect-square w-1/2 max-w-[9rem] items-center justify-center rounded-2xl border border-hairline bg-ground/40 font-display text-5xl font-extrabold tracking-[-0.02em] text-ink">
        {initials(name)}
      </span>
    </div>
  );
}
