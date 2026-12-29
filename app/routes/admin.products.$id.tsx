import type { Route } from "./+types/admin.products.$id";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { ProductEditor } from "../components/ProductEditor";
import { adminApps, adminProduct, adminTags } from "../lib/admin-api";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0)
    return { product: null, tags: [], apps: [], error: false } as const;
  try {
    // one read for the asset itself: an old link to a deleted pack is a
    // missing asset, not a reason to download the whole catalog
    const [product, tags, apps] = await Promise.all([
      adminProduct(id).catch(() => null),
      adminTags(),
      adminApps().catch(() => []),
    ]);
    return { product, tags, apps, error: false } as const;
  } catch {
    return { product: null, tags: [], apps: [], error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Edit asset" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-6 w-40" />
      <div className="mt-6 panel rounded-2xl px-5 py-4">
        <div className="skeleton h-4 w-64" />
      </div>
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <div className="panel rounded-2xl p-6">
            <div className="skeleton h-5 w-24" />
            <div className="skeleton mt-5 h-[74px]" />
            <div className="skeleton mt-4 h-32" />
          </div>
          <div className="panel h-48 rounded-2xl" />
        </div>
        <div className="panel h-96 rounded-2xl" />
      </div>
    </>
  );
}

export default function AdminProductEdit() {
  const { product, tags, apps, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const linkedApp = product?.appId ? apps.find((a) => a.appId === product.appId) : undefined;
  return (
    <>
      <Link
        to={linkedApp ? `/admin/apps/${linkedApp.id}` : "/admin/products"}
        className="mb-3 inline-flex items-center gap-1 font-chrome text-[12.5px] font-bold tracking-[0.08em] text-dim uppercase transition-colors hover:text-ink"
      >
        <svg aria-hidden width="14" height="14" viewBox="0 0 16 16">
          <path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {linkedApp ? linkedApp.name : "Assets"}
      </Link>
      {!error && product ? (
        <>
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">{product.title}</h1>
          <p className="mt-2 text-dim">
            {linkedApp
              ? `App tier · ${linkedApp.name} · ${product.grantsTier === "pro" ? "Pro" : "Free"}`
              : `Asset #${product.id}`}
          </p>
          <div className="mt-6">
            <ProductEditor product={product} tags={tags} apps={apps} creating={false} />
          </div>
        </>
      ) : (
        <>
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">
            {error ? "Asset failed to load" : "Asset not found"}
          </h1>
          <p className="mt-4 flex flex-wrap items-center gap-3 text-dim">
            {error ? "The desk couldn't reach the assets." : "It may have been deleted, or the link is stale."}
            <Link to="/admin/products" className="btn btn-ghost">All assets</Link>
            {error && <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>}
          </p>
        </>
      )}
    </>
  );
}
