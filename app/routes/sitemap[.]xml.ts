import { fetchApps, fetchCatalog, settings, type AppShape } from "../lib/api";
import type { Pack } from "../data/products";
import { siteOrigin } from "../lib/seo";

/**
 * Built from the live catalog rather than a hand-maintained list, so a new
 * pack appears without anyone remembering to edit a file. Only canonical,
 * indexable pages are listed.
 */
export async function loader({ request }: { request: Request }) {
  const origin = siteOrigin(request);
  // A hidden store answers every URL with the holding page. Listing those URLs
  // would invite crawlers to file the holding page, so the sitemap goes empty
  // until the store is open again (the pages also carry noindex).
  const hidden = await settings(request)
    .then((s) => s.store_hidden === "true")
    .catch(() => false);
  const packs: Pack[] = hidden ? [] : await fetchCatalog().catch(() => []);
  const apps: AppShape[] = hidden ? [] : await fetchApps().catch(() => []);

  // Date-only W3C lastmod. A pack the backend reports no date for gets none:
  // a made-up date is worse than a missing one.
  const day = (iso?: string) => (iso ? String(iso).slice(0, 10) : undefined);
  const newest = packs.reduce<string | undefined>(
    (latest, p) => (p.updatedAt && (!latest || p.updatedAt > latest) ? p.updatedAt : latest),
    undefined,
  );
  const appNewest = (app: AppShape) =>
    app.tiers.reduce<string | undefined>(
      (latest, t) => (t.updatedAt && (!latest || t.updatedAt > latest) ? t.updatedAt : latest),
      undefined,
    );

  // An empty <urlset> fails many sitemap validators ("required tag: url"),
  // so even a hidden store lists the homepage. The page itself carries
  // noindex, so Google will not file it.
  const urls: { loc: string; lastmod?: string }[] = hidden
    ? [{ loc: `${origin}/` }]
    : [
        { loc: `${origin}/`, lastmod: day(newest) },
        { loc: `${origin}/catalog`, lastmod: day(newest) },
        { loc: `${origin}/apps`, lastmod: day(apps.reduce<string | undefined>((l, a) => { const d = appNewest(a); return d && (!l || d > l) ? d : l; }, undefined)) },
        ...packs.map((pack) => ({
          loc: `${origin}/pack/${pack.slug}`,
          lastmod: day(pack.updatedAt),
        })),
        ...apps.map((app) => ({
          loc: `${origin}/apps/${app.appId}`,
          lastmod: day(appNewest(app)),
        })),
        { loc: `${origin}/policies` },
      ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${u.loc}</loc>${u.lastmod ? `\n    <lastmod>${u.lastmod}</lastmod>` : ""}
  </url>`,
  )
  .join("\n")}
</urlset>
`;

  return new Response(xml, {
    headers: {
      "Content-Type": "application/xml; charset=utf-8",
      "Cache-Control": hidden ? "no-store" : "public, max-age=3600",
    },
  });
}
