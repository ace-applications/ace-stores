/** Storefront tag curation shared by catalog, Apps, and library. */

export interface StorefrontTag {
  id: number;
  name: string;
}

/** Settings store curated tag ids as a comma-separated string. */
export function curatedTagIds(value?: string | null): number[] {
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  ];
}

/** A URL tag is active only when it is numeric and admin-curated. */
export function selectedStorefrontTag(value: string | null, allowedIds: readonly number[]): number | null {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const id = Number(value);
  return allowedIds.includes(id) ? id : null;
}

/** Customer-facing tag lists show only curated tags, in their existing order. */
export function visibleCuratedTags<T extends { id: number }>(
  tags: readonly T[] | undefined,
  allowedIds: readonly number[],
): T[] {
  if (!tags || allowedIds.length === 0) return [];
  const allowed = new Set(allowedIds);
  return tags.filter((tag) => allowed.has(tag.id));
}
