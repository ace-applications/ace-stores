/** Buyer-facing feature label for the store. The desk may write "Label | key";
 *  buyers read the label. A bare key is humanized
 *  ("peak_normalization" → "Peak normalization"). */
export function featureLabel(raw: string): string {
  const [label, key] = raw.split("|");
  if (key !== undefined && label.trim()) return label.trim();
  const clean = (key ?? raw)
    .trim()
    .replace(/^(pro|free)\./i, "")
    .replace(/[._-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!clean) return raw;
  return clean[0].toUpperCase() + clean.slice(1);
}

/** The exact key the desktop app checks: the part after "|" when a label is
 *  present, otherwise the whole string. */
export function featureKey(raw: string): string {
  const [label, key] = raw.split("|");
  return (key !== undefined && label.trim() ? key : raw).trim();
}
