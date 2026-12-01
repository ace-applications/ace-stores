import type { Pack } from "../data/products";

/**
 * Authored cover art, generated per pack — synthetic placeholders for real
 * label artwork (disclosed in the footer). Deterministic duotone
 * compositions in the pack's cover hue: cut-frame motifs for video packs,
 * waveform motifs for audio packs.
 */

const HUES = [
  { hi: "#8b5cf6", lo: "#31156b" }, // violet
  { hi: "#22d3ee", lo: "#0d4a58" }, // cyan
  { hi: "#fb923c", lo: "#6b2a10" }, // orange
  { hi: "#e879f9", lo: "#5b1e66" }, // magenta
  { hi: "#60a5fa", lo: "#1e3a6b" }, // blue
  { hi: "#a3e635", lo: "#3a530d" }, // lime
];

function hueFor(pack: Pack) {
  const idx = pack.id.charCodeAt(pack.id.length - 1) % HUES.length;
  return HUES[idx];
}

/** Fit the product name into 336px of the 400px viewBox: step the size down,
 *  then wrap onto up to three lines. A long title runs off the cover if it is
 *  only shrunk, and the cover is the product, so it must read in full. */
function coverTitle(name: string): { size: number; lines: string[] } {
  const n = name.length;
  const size = n <= 14 ? 34 : n <= 18 ? 28 : n <= 24 ? 23 : n <= 30 ? 19 : n <= 48 ? 16 : 13;
  const per = Math.max(8, Math.floor(336 / (size * 0.56))); // 0.56em is the mean glyph width here
  const lines: string[] = [];
  for (const word of name.split(/\s+/).filter(Boolean)) {
    const last = lines[lines.length - 1];
    if (last === undefined || last.length + 1 + word.length > per) lines.push(word);
    else lines[lines.length - 1] = `${last} ${word}`;
  }
  return { size, lines: lines.slice(0, 3) };
}

/** simple deterministic bar heights, seeded off the pack id */
export function barsFor(pack: Pack, n: number): number[] {
  let a = pack.id.charCodeAt(0) * 31 + pack.id.length * 97;
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    a = (a * 1103515245 + 12345) % 2147483648;
    out.push(0.18 + ((a >>> 8) % 1000) / 1000 * 0.82);
  }
  return out;
}

export function CoverArt({
  pack,
  className = "",
  showTitle = true,
}: {
  pack: Pack;
  className?: string;
  showTitle?: boolean;
}) {
  const hue = hueFor(pack);
  const isVideo = pack.family === "video";
  const gid = `g-${pack.id}`;
  const title = coverTitle(pack.name);

  return (
    <svg
      viewBox="0 0 400 400"
      className={className}
      role="img"
      aria-label={`${pack.name} cover`}
    >
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={hue.hi} />
          <stop offset="100%" stopColor={hue.lo} />
        </linearGradient>
        {/* title scrim: white type on a lime or orange cover fell under 4.5:1.
            A soft gradient keeps the band invisible where the hairline was. */}
        <linearGradient id={`${gid}-scrim`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0b0c10" stopOpacity="0.62" />
          <stop offset="45%" stopColor="#0b0c10" stopOpacity="0.46" />
          <stop offset="100%" stopColor="#0b0c10" stopOpacity="0" />
        </linearGradient>
      </defs>

      <rect width="400" height="400" fill={`url(#${gid})`} />

      {pack.imageUrl ? (
        // real product thumbnail; expired presigned URLs fall back to the gradient above
        <image href={pack.imageUrl} width="400" height="400" preserveAspectRatio="xMidYMid slice" />
      ) : isVideo ? (
        <>
          {/* cut-frame motif: two offset frames with a whip seam */}
          <g opacity="0.32">
            <rect x="36" y="120" width="150" height="150" fill="#0b0c10" />
            <rect x="214" y="130" width="150" height="150" fill="#0b0c10" />
          </g>
          <g opacity="0.9">
            <rect x="52" y="104" width="150" height="150" fill="#0b0c10" opacity="0.55" />
            <rect x="198" y="146" width="150" height="150" fill="#ffffff" opacity="0.14" />
          </g>
          <rect x="188" y="60" width="5" height="280" fill="#0b0c10" opacity="0.6" transform="rotate(8 200 200)" />
        </>
      ) : (
        <>
          {/* waveform motif: bar field */}
          <g fill="#0b0c10" opacity="0.62">
            {barsFor(pack, 16).map((v, i) => (
              <rect key={i} x={40 + i * 21} y={340 - v * 230} width="12" height={v * 230} rx="6" />
            ))}
          </g>
          <g fill="#ffffff" opacity="0.85">
            {barsFor(pack, 9).map((v, i) => (
              <rect key={i} x={76 + i * 30} y={330 - v * 190} width="16" height={v * 190} rx="8" />
            ))}
          </g>
        </>
      )}

      {showTitle && (
        <>
          <rect x="0" y="0" width="400" height="210" fill={`url(#${gid}-scrim)`} />
          <text
            x="32"
            y={72 - (title.lines.length - 1) * Math.round(title.size * 1.06)}
            fill="#ffffff"
            fontFamily="Red Rose, Inter Tight, Inter, sans-serif"
            fontWeight="700"
            fontSize={title.size}
            letterSpacing="-0.5"
          >
            {title.lines.map((line, i) => (
              <tspan key={i} x="32" dy={i === 0 ? 0 : Math.round(title.size * 1.06)}>
                {line}
              </tspan>
            ))}
          </text>
          <text
            x="32"
            y="96"
            fill="#ffffff"
            fontFamily="Inter Tight, Inter, sans-serif"
            fontWeight="600"
            fontSize="13"
            letterSpacing="2.4"
          >
            {pack.formats.length > 0
              ? pack.family === "video"
                ? "TRANSITIONS"
                : "SOUND PACK"
              : "ACE STORES"}
          </text>
          <rect x="32" y="352" width="44" height="4" fill="#ffffff" opacity="0.55" />
        </>
      )}
    </svg>
  );
}
