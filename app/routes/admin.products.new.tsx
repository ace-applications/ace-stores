import type { Route } from "./+types/admin.products.new";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { ProductEditor } from "../components/ProductEditor";
import { adminApps, adminTags } from "../lib/admin-api";

export async function clientLoader() {
  try {
    const [tags, apps] = await Promise.all([adminTags(), adminApps().catch(() => [])]);
    return { tags, apps, error: false } as const;
  } catch {
    return { tags: [], apps: [], error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — New asset" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-6 w-48" />
      <div className="mt-6 panel rounded-2xl p-6">
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="skeleton h-[74px] sm:col-span-2" />
          <div className="skeleton h-[74px]" />
          <div className="skeleton h-[74px]" />
        </div>
        <div className="skeleton mt-4 h-9 w-24" />
      </div>
    </>
  );
}

export default function AdminProductNew() {
  const { tags, apps, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  return (
    <>
      <Link to="/admin/products" className="mb-3 inline-flex items-center gap-1 font-chrome text-[12.5px] font-bold tracking-[0.08em] text-dim uppercase transition-colors hover:text-ink">
        <svg aria-hidden width="14" height="14" viewBox="0 0 16 16">
          <path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Assets
      </Link>
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">New asset</h1>
      <p className="mt-2 text-dim">Create a draft first. You can add media, tags and files right after.</p>
      {error ? (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load tags
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
        </p>
      ) : (
        <div className="mt-6">
          <ProductEditor product={null} tags={tags} apps={apps} creating />
        </div>
      )}
    </>
  );
}
