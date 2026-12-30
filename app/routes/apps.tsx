import type { Route } from "./+types/apps";
import { Link, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { formatPrice } from "../data/products";
import { fetchApps, fetchTags, settings, type AppShape } from "../lib/api";
import { curatedTagIds, selectedStorefrontTag, visibleCuratedTags } from "../lib/storefront-tags";
import { abs, pageMeta } from "../lib/seo";
import logoMain from "../../assets/Logo/ACE-Stores-logo-white.png";
import { AppMonogram } from "../components/AppMonogram";

export async function loader({ request }: Route.LoaderArgs) {
  try {
    const [apps, allTags, s] = await Promise.all([
      fetchApps(),
      fetchTags(request).catch(() => []),
      settings(request).catch(() => ({}) as { app_storefront_tags?: string }),
    ]);
    const curatedIds = curatedTagIds(s.app_storefront_tags);
    const tagFilters = curatedIds.flatMap((id) => {
      const tag = allTags.find((x) => x.id === id);
      if (!tag) return [];
      return [
        {
          id,
          name: tag.name,
          count: apps.reduce((count, app) => count + Number(app.tags.some((t) => t.id === id)), 0),
        },
      ];
    });
    return { apps, tagFilters, error: false } as const;
  } catch {
    return {
      apps: [] as AppShape[],
      tagFilters: [] as { id: number; name: string; count: number }[],
      error: true,
    } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  const metas: Route.MetaDescriptors = pageMeta({
    title: "Apps — ACE Software | ACE Stores",
    description:
      "Apps made by ACE. See what each app does, compare available Free and Pro versions, and get a license tied to your ACE account.",
    image: abs(logoMain),
  });
  return metas;
}

function tierSummary(app: AppShape): string {
  const order = (t: { grantsTier: string | null }) =>
    t.grantsTier === "free" ? 0 : t.grantsTier === "pro" ? 1 : 2;
  return [...app.tiers]
    .sort((a, b) => order(a) - order(b))
    .map((t) => {
      const label =
        t.grantsTier === "pro" ? "Pro" : t.grantsTier === "free" ? "Free" : t.title;
      return t.price > 0 ? `${label} ${formatPrice(t.price)}` : label;
    })
    .join(" · ");
}

export default function Apps() {
  const { apps, tagFilters, error } = useLoaderData<typeof loader>();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();

  const curatedIds = tagFilters.map((tag) => tag.id);
  const selectedTag = selectedStorefrontTag(searchParams.get("tag"), curatedIds);
  const setTag = (value: number | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set("tag", String(value));
    else next.delete("tag");
    setSearchParams(next, { replace: true });
  };

  const shown =
    selectedTag === null
      ? apps
      : apps.filter((app) => app.tags.some((t) => t.id === selectedTag));

  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-4xl font-extrabold tracking-[-0.02em] text-ink uppercase">
          Apps
        </h1>
        <span className="label-caps tnum">
          {shown.length} app{shown.length === 1 ? "" : "s"}
        </span>
      </div>
      <p className="mt-3 max-w-[60ch] text-[14.5px] leading-relaxed text-dim">
        Apps made by ACE. Free or Pro versions are listed where available — the license lives on
        your ACE account.
      </p>

      {tagFilters.length > 0 && (
        <div
          className="mt-6 flex flex-wrap items-center gap-1.5"
          role="group"
          aria-label="Filter apps by tag"
        >
          <button
            type="button"
            className="chip"
            data-on={selectedTag === null}
            aria-pressed={selectedTag === null}
            onClick={() => setTag(null)}
          >
            all <span className={selectedTag === null ? "tnum" : "tnum text-dim"}>{apps.length}</span>
          </button>
          {tagFilters.map((t) => (
            <button
              key={t.id}
              type="button"
              className="chip"
              data-on={selectedTag === t.id}
              aria-pressed={selectedTag === t.id}
              onClick={() => setTag(selectedTag === t.id ? null : t.id)}
            >
              {t.name}{" "}
              <span className={selectedTag === t.id ? "tnum" : "tnum text-dim"}>{t.count}</span>
            </button>
          ))}
        </div>
      )}

      {shown.length > 0 ? (
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {shown.map((app) => {
            const cardTags = visibleCuratedTags(app.tags, curatedIds);
            return (
            <Link
              key={app.appId}
              to={`/apps/${encodeURIComponent(app.appId)}`}
              className="panel card-lift group block overflow-hidden rounded-2xl"
              aria-label={`View ${app.name}`}
            >
              <div className="relative aspect-square w-full overflow-hidden">
                {app.thumbnailUrl ? (
                  <img
                    src={app.thumbnailUrl}
                    alt={`${app.name} cover`}
                    className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-105"
                  />
                ) : (
                  <AppMonogram name={app.name} className="h-full w-full" />
                )}
              </div>
              <div className="p-4">
                {cardTags.length > 0 && (
                  <div className="label-caps">{cardTags.map((t) => t.name).join(" · ")}</div>
                )}
                <h2
                  className={`font-display text-xl font-bold tracking-[-0.01em] text-ink group-hover:text-accent-text ${cardTags.length > 0 ? "mt-1.5" : ""}`}
                >
                  {app.name}
                </h2>
                {app.tiers.length === 0 ? (
                  <div className="mt-2">
                    <span className="chip">not on sale</span>
                  </div>
                ) : (
                  <div className="tnum mt-2 text-[13px] text-dim">{tierSummary(app)}</div>
                )}
              </div>
            </Link>
            );
          })}
        </div>
      ) : (
        <div className="panel mt-8 rounded-2xl px-6 py-20 text-center">
          <svg viewBox="0 0 48 48" className="mx-auto w-12" aria-hidden>
            <rect x="10" y="10" width="28" height="28" rx="4" fill="none" stroke="var(--color-hairline)" strokeWidth="2" />
            <path d="M19 17v14l12-7z" fill="none" stroke="var(--color-hairline)" strokeWidth="2" strokeLinejoin="round" />
          </svg>
          <p className="mt-6 font-display text-2xl font-bold text-ink">
            {error
              ? "Apps unreachable."
              : selectedTag !== null
                ? "No apps carry that tag."
                : "No apps yet."}
          </p>
          <p className="mx-auto mt-2 max-w-[48ch] text-[14px] text-dim">
            {error
              ? "We couldn't load the apps just now. Try again in a moment."
              : selectedTag !== null
                ? "Try clearing the tag to see every app."
                : "Apps made by ACE land here as soon as they are live."}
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
            selectedTag !== null && (
              <button type="button" className="btn btn-ghost mt-6" onClick={() => setTag(null)}>
                clear tag
              </button>
            )
          )}
        </div>
      )}
    </div>
  );
}
