import type { Route } from "./+types/admin.products._index";
import { useEffect, useState } from "react";
import { Link, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { formatPrice } from "../data/products";
import { adminProductsPage, adminStats } from "../lib/admin-api";

const PAGE = 20;

/** Product index: one compact row per pack, one page at a time; the heavy
 *  editing lives on /admin/products/:id. */
export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const params = new URL(request.url).searchParams;
  const q = params.get("q") ?? "";
  const page = Math.max(0, Math.trunc(Number(params.get("page") ?? 0)) || 0);
  try {
    const [products, stats] = await Promise.all([
      adminProductsPage({ q, limit: PAGE, offset: page * PAGE }),
      adminStats(),
    ]);
    return {
      products: products.rows,
      total: products.total,
      drafts: stats.products.drafts,
      q,
      page,
      error: false,
    } as const;
  } catch {
    return { products: [], total: 0, drafts: 0, q, page, error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Assets" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="flex items-baseline justify-between">
        <div className="skeleton h-8 w-44" />
        <div className="skeleton h-9 w-36" />
      </div>
      <div className="mt-6 space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="panel flex items-center gap-4 rounded-2xl p-4">
            <div className="skeleton h-12 w-12 rounded-lg" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-4 w-40" />
              <div className="skeleton h-3 w-56" />
            </div>
            <div className="skeleton h-4 w-16" />
          </div>
        ))}
      </div>
    </>
  );
}

export default function AdminProductsIndex() {
  const { products, total, drafts, q, page, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(q);

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  // typing waits for a pause: every keystroke would otherwise be a query
  useEffect(() => {
    const t = setTimeout(() => {
      const trimmed = search.trim();
      if (trimmed !== q) setParam("q", trimmed || null);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setParam is URL state, not a value
  }, [search, q]);

  const pageCount = Math.max(1, Math.ceil(total / PAGE));

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Assets</h1>
          {drafts > 0 && <p className="label-caps mt-1 text-dim">{drafts} draft{drafts > 1 ? "s" : ""} hidden from the storefront</p>}
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          <label className="field flex min-w-0 basis-[17rem] items-center gap-2 py-1.5 sm:min-w-[16rem]">
            <span className="sr-only">Search assets</span>
            <input
              className="w-full bg-transparent text-ink outline-none"
              placeholder="Search title…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <Link to="/admin/products/new" className="btn btn-primary shrink-0 whitespace-nowrap">New asset</Link>
        </div>
      </div>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load assets
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
        </p>
      )}

      <div className="mt-6" aria-busy={error}>
        {!error && products.length === 0 ? (
          <div className="panel rounded-2xl p-6">
            <p className="text-dim">{q ? "No assets match that search." : "No assets yet."}</p>
            <p className="label-caps mt-2">create one with “new asset”, then attach files and a cover</p>
          </div>
        ) : (
          <>
            <div className="mb-2 hidden grid-cols-[3rem_minmax(0,1fr)_5rem_5rem_1rem] items-center gap-4 px-4 sm:grid">
              <span aria-hidden />
              <span className="label-caps">Asset</span>
              <span className="label-caps">Files</span>
              <span className="label-caps text-end">Price</span>
              <span aria-hidden />
            </div>
            <div className="space-y-2">
              {products.map((p) => (
                <Link
                  key={p.id}
                  to={`/admin/products/${p.id}`}
                  className="panel card-lift grid grid-cols-[3rem_minmax(0,1fr)_auto_1rem] items-center gap-4 rounded-2xl p-4 text-ink sm:grid-cols-[3rem_minmax(0,1fr)_5rem_5rem_1rem]"
                  aria-label={`Edit ${p.title}`}
                >
                  {p.thumbnailUrl ? (
                    <img src={p.thumbnailUrl} alt="" className="h-12 w-12 shrink-0 rounded-lg border border-hairline object-cover" />
                  ) : (
                    <div className="h-12 w-12 shrink-0 rounded-lg border border-hairline" aria-hidden />
                  )}
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-display font-bold">{p.title}</span>
                      {!p.published && <span className="chip">draft</span>}
                      {p.appId && (
                        <span className="chip">app · {p.grantsTier ?? "—"}</span>
                      )}
                    </div>
                    <div className="mt-0.5 truncate text-[13px] text-dim">
                      {p.tags.length > 0
                        ? p.tags.map((t) => t.name).join(" · ")
                        : p.appId
                          ? `license for ${p.appId}`
                          : "no tags"}
                    </div>
                  </div>
                  <span className="label-caps tnum hidden sm:block">{p.files.length} file{p.files.length === 1 ? "" : "s"}</span>
                  <span className="tnum text-end">{formatPrice(p.price)}</span>
                  <svg aria-hidden width="16" height="16" viewBox="0 0 16 16" className="shrink-0 text-dim">
                    <path d="M6 3.5 10.5 8 6 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </Link>
              ))}
            </div>
          </>
        )}
      </div>

      {total > PAGE && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <span className="label-caps tnum">
            assets {page * PAGE + 1}–{page * PAGE + products.length} of {total}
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
              disabled={page + 1 >= pageCount}
              onClick={() => setParam("page", String(page + 1))}
            >
              next
            </button>
          </div>
        </div>
      )}
    </>
  );
}
