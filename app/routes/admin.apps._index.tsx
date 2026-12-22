import type { Route } from "./+types/admin.apps._index";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { adminApps } from "../lib/admin-api";

/** Apps index: one card per app, with its linked Free/Pro license products. */
export async function clientLoader() {
  try {
    return { apps: await adminApps(), error: false } as const;
  } catch {
    return { apps: [], error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Apps" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="flex items-baseline justify-between">
        <div className="skeleton h-8 w-32" />
        <div className="skeleton h-9 w-28" />
      </div>
      <div className="mt-6 space-y-3">
        {[0, 1].map((i) => (
          <div key={i} className="panel flex items-center gap-4 rounded-2xl p-4">
            <div className="skeleton h-12 w-12 rounded-lg" />
            <div className="flex-1 space-y-2">
              <div className="skeleton h-4 w-40" />
              <div className="skeleton h-3 w-56" />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

export default function AdminAppsIndex() {
  const { apps, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">
            Apps
          </h1>
          <p className="mt-1 text-[13.5px] text-dim">
            Desktop apps and their Free/Pro license products.
          </p>
        </div>
        <Link to="/admin/apps/new" className="btn btn-primary shrink-0 whitespace-nowrap">
          New app
        </Link>
      </div>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load apps
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>
            Retry
          </button>
        </p>
      )}

      {!error && apps.length === 0 ? (
        <div className="panel mt-6 rounded-2xl p-6">
          <p className="text-dim">No apps yet.</p>
          <p className="label-caps mt-2">
            create one with “new app”, then link its free and pro products from the asset editor
          </p>
        </div>
      ) : (
        <div className="mt-6 space-y-3">
          {apps.map((app) => (
            <article key={app.id} className="panel rounded-2xl p-4">
              <div className="flex flex-wrap items-start gap-4">
                {app.thumbnailUrl ? (
                  <img
                    src={app.thumbnailUrl}
                    alt=""
                    className="h-12 w-12 shrink-0 rounded-lg border border-hairline object-cover"
                  />
                ) : (
                  <div className="h-12 w-12 shrink-0 rounded-lg border border-hairline" aria-hidden />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={`/admin/apps/${app.id}`}
                      className="font-display text-lg font-bold text-ink hover:text-accent-text"
                    >
                      {app.name}
                    </Link>
                    <span className="chip" data-on={app.status === "active"}>
                      {app.status}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate font-chrome text-[12.5px] text-dim">
                    {app.appId}
                    {app.tags.length > 0 ? ` · ${app.tags.map((t) => t.name).join(" · ")}` : ""}
                  </div>
                  <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2">
                    {app.products.length === 0 ? (
                      <span className="label-caps text-dim">
                        no license products linked yet
                      </span>
                    ) : (
                      app.products
                        .slice()
                        .sort(
                          (a, b) =>
                            Number(a.grantsTier !== "free") - Number(b.grantsTier !== "free"),
                        )
                        .map((p) => (
                          <Link
                            key={p.id}
                            to={`/admin/products/${p.id}`}
                            className="inline-flex flex-wrap items-center gap-2 text-[13.5px] text-ink hover:text-accent-text"
                          >
                            <span className="label-caps">{p.grantsTier ?? "tier"}</span>
                            <span className="truncate">{p.title}</span>
                            {!p.published && <span className="chip">draft</span>}
                          </Link>
                        ))
                    )}
                  </div>
                </div>
                <Link to={`/admin/apps/${app.id}`} className="btn btn-ghost shrink-0">
                  Edit
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </>
  );
}
