import type { Route } from "./+types/admin.apps.new";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { AppEditor } from "../components/AppEditor";
import { adminTags, type AdminTag } from "../lib/admin-api";

export async function clientLoader() {
  try {
    return { tags: await adminTags(), tagsError: false } as const;
  } catch {
    return { tags: [] as AdminTag[], tagsError: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — New app" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-6 w-32" />
      <div className="mt-6 panel rounded-2xl p-6">
        <div className="mt-5 grid gap-4 sm:grid-cols-2">
          <div className="skeleton h-[74px]" />
          <div className="skeleton h-[74px]" />
          <div className="skeleton h-28 sm:col-span-2" />
          <div className="skeleton h-32" />
          <div className="skeleton h-32" />
        </div>
        <div className="skeleton mt-4 h-9 w-24" />
      </div>
    </>
  );
}

export default function AdminAppNew() {
  const { tags, tagsError } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  return (
    <>
      <Link
        to="/admin/apps"
        className="mb-3 inline-flex items-center gap-1 font-chrome text-[12.5px] font-bold tracking-[0.08em] text-dim uppercase transition-colors hover:text-ink"
      >
        <svg aria-hidden width="14" height="14" viewBox="0 0 16 16">
          <path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Apps
      </Link>
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">
        New app
      </h1>
      <p className="mt-2 text-dim">
        Fill in the app details. You can add a cover, tags and its Free and Pro products after
        you create it.
      </p>
      {tagsError && (
        <p className="mt-4 flex flex-wrap items-center gap-3 text-[13px] text-dim" role="status">
          Tags didn&apos;t load — you can still create the app and tag it later.
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>
            Retry tags
          </button>
        </p>
      )}
      <div className="mt-6">
        <AppEditor app={null} tags={tags} creating />
      </div>
    </>
  );
}
