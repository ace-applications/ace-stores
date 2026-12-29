import type { Route } from "./+types/admin.apps.$id";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { AppEditor } from "../components/AppEditor";
import { adminApp, adminTags } from "../lib/admin-api";
import { errorStatus } from "../lib/errors";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  try {
    const [app, tags] = await Promise.all([
      adminApp(params.id).catch((err) => {
        if (errorStatus(err) === 404) return null;
        throw err;
      }),
      adminTags().catch(() => []),
    ]);
    return { app, tags, error: false } as const;
  } catch {
    return { app: null, tags: [], error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Edit app" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-6 w-32" />
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="panel rounded-2xl p-6">
          <div className="skeleton h-5 w-24" />
          <div className="skeleton mt-5 h-[74px]" />
          <div className="skeleton mt-4 h-28" />
          <div className="skeleton mt-4 h-32" />
        </div>
        <div className="panel h-96 rounded-2xl" />
      </div>
    </>
  );
}

export default function AdminAppEdit() {
  const { app, tags, error } = useLoaderData<typeof clientLoader>();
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
      {!error && app ? (
        <>
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">
            {app.name}
          </h1>
          <p className="mt-2 text-dim">
            App · <span className="font-chrome text-[13px]">{app.appId}</span>
          </p>
          <div className="mt-6">
            <AppEditor app={app} tags={tags} creating={false} />
          </div>
        </>
      ) : (
        <>
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">
            {error ? "App failed to load" : "App not found"}
          </h1>
          <p className="mt-4 flex flex-wrap items-center gap-3 text-dim">
            {error ? "The desk couldn't reach the apps." : "It may have been deleted, or the link is stale."}
            <Link to="/admin/apps" className="btn btn-ghost">All apps</Link>
            {error && (
              <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>
                Retry
              </button>
            )}
          </p>
        </>
      )}
    </>
  );
}
