import type { Route } from "./+types/catalog";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { FAMILY_LABEL, type Family, type Pack } from "../data/products";
import { fetchCatalogFacets, fetchCatalogPage, settings } from "../lib/api";
import { abs, pageMeta } from "../lib/seo";
import logoMain from "../../assets/Logo/ACE-Stores-logo-white.png";
import { PackCard } from "../components/PackCard";

const PAGE = 12;

type Sort = "new" | "price-asc" | "price-desc";
const SORTS: Sort[] = ["new", "price-asc", "price-desc"];

const EMPTY_FACETS = { total: 0, families: [], formats: [], tags: [] };

/** Filters, sort and page live in the URL, because the service does the
 *  filtering now — a client-side filter over one page would search a page. */
export async function loader({ request }: Route.LoaderArgs) {
  const params = new URL(request.url).searchParams;
  const familyParam = params.get("family");
  const family = familyParam === "video" || familyParam === "audio" ? familyParam : undefined;
  const tagParam = params.get("tag");
  const tag = tagParam && /^[1-9]\d*$/.test(tagParam) ? Number(tagParam) : undefined;
  const formatParam = params.get("format");
  const format = formatParam && /^[a-z0-9]{1,12}$/i.test(formatParam) ? formatParam.toUpperCase() : undefined;
  const sortParam = params.get("sort");
  const sort = SORTS.includes(sortParam as Sort) ? (sortParam as Sort) : "new";
  const page = Math.max(0, Math.trunc(Number(params.get("page") ?? 0)) || 0);

  try {
    const [catalog, facets, s] = await Promise.all([
      fetchCatalogPage({ family, tag, format, sort, limit: PAGE, offset: page * PAGE }),
      fetchCatalogFacets(),
      settings(request).catch(() => ({}) as { storefront_tags?: string }),
    ]);
    const chosenTagIds = (s.storefront_tags ?? "")
      .split(",")
      .map(Number)
      .filter((n) => Number.isInteger(n) && n > 0);
    const tagFilters = chosenTagIds.length
      ? (facets.tags ?? []).filter((t) => chosenTagIds.includes(t.id))
      : [];
    return {
      packs: catalog.rows,
      total: catalog.total,
      facets,
      tagFilters,
      page,
      family: family ?? null,
      tag: tag ?? null,
      format: format ?? null,
      sort,
      error: false,
    } as const;
  } catch {
    return {
      packs: [] as Pack[],
      total: 0,
      facets: EMPTY_FACETS,
      tagFilters: [] as { id: number; name: string; count: number }[],
      page,
      family: family ?? null,
      tag: tag ?? null,
      format: format ?? null,
      sort,
      error: true,
    } as const;
  }
}

export function meta({ matches }: Route.MetaArgs) {
  const match = matches.find((m) => m?.id === "routes/catalog");
  const data = match && "loaderData" in match ? (match.loaderData as { packs: Pack[] }) : undefined;

  const metas: Route.MetaDescriptors = pageMeta({
    title: "Shop Video Transition Packs & Audio Assets | ACE Stores",
    description:
      "Shop every ACE video transition pack and audio asset — one price each. Filter by family and format, and see exact file lists before you buy.",
    image: abs(logoMain),
  });

  // The catalog is the store's main landing page, so it lists what it holds.
  // Built from the same packs the page renders — never a hand-maintained list.
  const packs = data?.packs ?? [];
  if (packs.length > 0) {
    metas.push({
      "script:ld+json": {
        "@context": "https://schema.org",
        "@type": "ItemList",
        name: "ACE Stores catalog",
        numberOfItems: packs.length,
        itemListElement: packs.map((pack, i) => ({
          "@type": "ListItem",
          position: i + 1,
          url: abs(`/pack/${pack.slug}`),
          item: {
            "@type": "Product",
            name: pack.name,
            description: pack.blurb,
            sku: String(pack.productId),
            brand: { "@type": "Brand", name: "ACE" },
            offers: {
              "@type": "Offer",
              price: pack.price,
              priceCurrency: "EGP",
              url: abs(`/pack/${pack.slug}`),
            },
          },
        })),
      },
    });
  }

  return metas;
}

type FamilyFilter = "all" | Family;

export default function Catalog() {
  const { packs, total, facets, tagFilters, page, family, tag, format, sort, error } = useLoaderData<typeof loader>();
  const [searchParams, setSearchParams] = useSearchParams();
  const revalidator = useRevalidator();
  const familyFilter: FamilyFilter = family ?? "all";

  /** one place to write the URL: any filter change returns to page 1 */
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  const familyCount = (f: FamilyFilter) =>
    f === "all" ? facets.total : (facets.families.find((x) => x.value === f)?.count ?? 0);

  const first = total === 0 ? 0 : page * PAGE + 1;
  const last = page * PAGE + packs.length;

  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-4xl font-extrabold tracking-[-0.02em] text-ink uppercase">
          {/* The H1 names the goods for the query a buyer types, not the page
              label — "The catalog" matched nothing on its own. */}
          {familyFilter === "all"
            ? "Video transitions & audio assets"
            : familyFilter === "video"
              ? "Video transition packs"
              : "Audio asset packs"}
        </h1>
        <span className="label-caps tnum">
          {total} pack{total === 1 ? "" : "s"}
        </span>
      </div>

      <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 rounded-2xl border border-hairline bg-panel px-5 py-4">
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Family">
          {(["all", "video", "audio"] as FamilyFilter[]).map((f) => (
            <button
              key={f}
              type="button"
              className="chip"
              data-on={familyFilter === f}
              aria-pressed={familyFilter === f}
              onClick={() => setParam("family", f === "all" ? null : f)}
            >
              {f === "all" ? "all" : FAMILY_LABEL[f]}{" "}
              {/* the count inherits the chip's ink when it is active — grey on
                  violet was 1.5:1 */}
              <span className={familyFilter === f ? "tnum" : "tnum text-dim"}>{familyCount(f)}</span>
            </button>
          ))}
        </div>

        {tagFilters.length > 0 && (
          <div
            className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
            role="group"
            aria-label="Tags"
          >
            {tagFilters.map((t) => (
              <button
                key={t.id}
                type="button"
                className="chip shrink-0"
                data-on={tag === t.id}
                aria-pressed={tag === t.id}
                onClick={() => setParam("tag", tag === t.id ? null : String(t.id))}
              >
                {t.name}{" "}
                <span className={tag === t.id ? "tnum" : "tnum text-dim"}>{t.count}</span>
              </button>
            ))}
          </div>
        )}

        {facets.formats.length > 0 && (
          <div
            className="flex min-w-0 flex-nowrap items-center gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible sm:pb-0"
            role="group"
            aria-label="Format"
          >
            {facets.formats.map((f) => (
              <button
                key={f.value}
                type="button"
                className="chip shrink-0"
                data-on={format === f.value}
                aria-pressed={format === f.value}
                onClick={() => setParam("format", format === f.value ? null : f.value)}
              >
                {f.value}{" "}
                <span className={format === f.value ? "tnum" : "tnum text-dim"}>{f.count}</span>
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center gap-1.5 sm:ms-auto" role="group" aria-label="Sort">
          <span className="label-caps">sort</span>
          {(
            [
              ["new", "newest"],
              ["price-asc", "price low"],
              ["price-desc", "price high"],
            ] as [Sort, string][]
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              className="chip"
              data-on={sort === value}
              aria-pressed={sort === value}
              onClick={() => setParam("sort", value === "new" ? null : value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {packs.length > 0 ? (
        <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
          {packs.map((p, i) => (
            <PackCard key={p.id} pack={p} delay={Math.min(i, 7) * 50} />
          ))}
        </div>
      ) : (
        <div className="panel mt-8 rounded-2xl px-6 py-20 text-center">
          <svg viewBox="0 0 48 48" className="mx-auto w-12" aria-hidden>
            <rect x="8" y="14" width="32" height="26" rx="4" fill="none" stroke="var(--color-hairline)" strokeWidth="2" />
            <path d="M8 22h32M20 14v-4h8v4" fill="none" stroke="var(--color-hairline)" strokeWidth="2" />
            <circle cx="24" cy="30" r="3" fill="var(--color-accent)" />
          </svg>
          <p className="mt-6 font-display text-2xl font-bold text-ink">
            {error
              ? "Catalog unreachable."
              : total > 0
                ? "This page is past the end of the catalog."
                : "Nothing matches those filters."}
          </p>
          <p className="mx-auto mt-2 max-w-[48ch] text-[14px] text-dim">
            {error
              ? "We couldn't load the catalog just now. Try again in a moment."
              : total > 0
                ? "The catalog changed while you were paging — start again from the first page."
                : tag
                  ? "No packs carry that tag yet — try clearing the tag."
                  : format
                  ? `No packs ship in ${format} yet — try clearing the format.`
                  : familyFilter === "all"
                    ? "No packs in the catalog yet."
                    : `No ${FAMILY_LABEL[familyFilter].toLowerCase()} yet — try all families.`}
          </p>
          {error ? (
            <button
              type="button"
              className="btn btn-ghost mt-6"
              disabled={revalidator.state === "loading"}
              onClick={() => revalidator.revalidate()}
            >
              {revalidator.state === "loading" ? "loading…" : "try again"}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-ghost mt-6"
              onClick={() => {
                if (total > 0) setParam("page", null);
                else setSearchParams({}, { replace: true });
              }}
            >
              {total > 0 ? "first page" : "clear filters"}
            </button>
          )}
        </div>
      )}

      {total > PAGE && (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3">
          <span className="label-caps tnum">
            packs {first}–{last} of {total}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={page === 0}
              onClick={() => setParam("page", String(page - 1))}
            >
              previous
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={last >= total}
              onClick={() => setParam("page", String(page + 1))}
            >
              next
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
