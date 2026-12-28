import {
  isRouteErrorResponse,
  Link,
  Links,
  Meta,
  Outlet,
  redirect,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useLocation,
  useMatches,
} from "react-router";

import type { Route } from "./+types/root";
import { StoreProvider } from "./lib/store";
import { Nav } from "./components/Nav";
import { Footer } from "./components/Footer";
import { PageSkeleton, RouteProgress, useRouteChange } from "./components/Pending";
import { abs, pageMeta } from "./lib/seo";
import { API_BASE, settings } from "./lib/api";
import { hiddenStorefrontTabs } from "./lib/storefront-tabs";
import { wireInpCanary } from "./lib/inp-canary";
import logoMain from "../assets/Logo/ACE-Stores-logo-white.png";
// Imported, not string-built: Vite hashes these names at build time, so a
// hand-written /assets/<hash>.woff2 preload rots on the next font change.
import interTightFont from "../assets/Fonts/Inter_Tight/InterTight-VariableFont_wght.woff2";
import redRoseFont from "../assets/Fonts/Red_Rose/RedRose-VariableFont_wght.woff2";
import "./app.css";

// dev-only click→paint canary (tree-shaken in production); see lib/inp-canary
wireInpCanary();

export const links: Route.LinksFunction = () => [
  { rel: "icon", type: "image/png", href: "/favicon.png" },
  { rel: "apple-touch-icon", href: "/favicon.png" },
  // clients always talk to the API during hydration (get-session) — open the
  // TLS connection in parallel with the document fetch; the fetch sends
  // credentials, so the attribute must match or the connection is thrown away
  { rel: "preconnect", href: API_BASE, crossOrigin: "use-credentials" },
  // chrome text above the fold is Inter Tight/Red Rose — preload those two
  // faces (Janna/Inter render below the fold or as fallback); crossorigin is
  // required or the preload is discarded as a different mode.
  { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href: interTightFont },
  { rel: "preload", as: "font", type: "font/woff2", crossOrigin: "anonymous", href: redRoseFont },
];

/** Worker-rendered HTML is personalized (session in the page, announcements),
 *  so it must never sit in a shared cache: same rule as public/_headers but
 *  on the response itself, which _headers cannot touch for Worker output. */
export function headers() {
  return {
    "Cache-Control": "private, no-cache",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains; preload",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Content-Security-Policy": "frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  };
}

export async function loader({ request }: Route.LoaderArgs) {
  const url = new URL(request.url);
  // Normalize the path: collapse repeated slashes and drop a trailing slash
  // (except on the root). A stray "//" or "/catalog/" must not become a
  // separate, competing URL or a 500.
  let path = url.pathname.replace(/\/{2,}/g, "/");
  if (path.length > 1 && path.endsWith("/")) path = path.slice(0, -1);
  // One host, one protocol in production. Local dev sets an http origin and is
  // left alone, so the dev server keeps working.
  const configured = import.meta.env.VITE_SITE_URL;
  const prod = typeof configured === "string" && configured.startsWith("https://");
  const targetOrigin = prod ? new URL(configured as string).origin : url.origin;
  const hostMismatch = prod && (url.protocol !== "https:" || url.host !== new URL(configured as string).host);
  if (hostMismatch || path !== url.pathname) {
    return redirect(`${targetOrigin}${path}${url.search}`, { status: 301 });
  }
  try {
    const s = await settings(request);
    return {
      storeHidden: s.store_hidden === "true",
      hiddenTabs: hiddenStorefrontTabs(s.storefront_hidden_tabs),
    };
  } catch {
    return { storeHidden: false, hiddenTabs: [] };
  }
}

export function meta({}: Route.MetaArgs) {
  return pageMeta({
    title: "ACE Stores — asset packs for creators",
    description:
      "Asset packs for editors and producers, made and sold by ACE. One price per pack, instant self-serve download to your library.",
    image: abs(logoMain),
  });
}

/** Brand entity, declared once, via the homepage's meta. */
export function organizationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "ACE Stores",
    url: abs("/"),
    parentOrganization: { "@type": "Organization", name: "ACE LLC" },
    logo: abs(logoMain),
    description:
      "ACE LLC's own asset packs, sold direct to editors and producers.",
  };
}

export function Layout({ children }: { children: React.ReactNode }) {
  const { pathname } = useLocation();
  const rootData = useLoaderData<typeof loader>();
  // The desk is a separate surface: decide by the matched route tree, not by
  // URL spelling alone, so every /admin route keeps its own chrome.
  const matches = useMatches();
  const adminSurface =
    matches.some((m) => m.id.startsWith("routes/admin")) ||
    pathname === "/admin" ||
    pathname.startsWith("/admin/");
  // The desk owns its own skeleton (admin.layout); everywhere else a page
  // change paints the destination's shape while its loader runs.
  const routeChange = useRouteChange();
  const destination = adminSurface ? null : routeChange;
  // Hidden store: the coming-soon page and the hidden sign-in page carry no
  // store chrome. The desk keeps its header but never the buyer footer — its
  // shop links and buyer promise belong to the storefront, not the staff desk.
  const storeChrome = !rootData?.storeHidden || adminSurface;
  return (
    <html lang="en" dir="ltr">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme-color" content="#0b0c10" />
        {/* A hidden store serves a holding page on every URL. That page must
            never be filed as a result, so the whole site goes noindex until the
            store opens; route metas cannot undo this. */}
        {rootData?.storeHidden && <meta name="robots" content="noindex, nofollow" />}
        <Meta />
        <Links />
        {/* Self-referencing canonical — filter permutations must not compete
            with the clean catalog URL. */}
        <link rel="canonical" href={abs(pathname)} />
      </head>
      <body>
        <StoreProvider>
          <a
            href="#main"
            className="fixed top-3 start-3 z-50 -translate-y-[200%] rounded-lg bg-accent px-4 py-2 font-chrome text-[12.5px] font-bold tracking-[0.08em] text-ground uppercase focus:translate-y-0"
          >
            skip to content
          </a>
          {storeChrome && <Nav />}
          <main id="main" className="relative min-h-[70vh]">
            <RouteProgress />
            {destination ? <PageSkeleton path={destination} /> : children}
          </main>
          {storeChrome && !adminSurface && <Footer />}
        </StoreProvider>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
}

export default function App() {
  return <Outlet />;
}

/** Document hydration: the shop routes load on the server, so this only shows
 *  while the first client pass settles — same shape as the catalog. */
export function HydrateFallback() {
  return <PageSkeleton path="/" />;
}

export function ErrorBoundary({ error }: Route.ErrorBoundaryProps) {
  // "Signal Print" was the replaced visual world (PRODUCT.md); keep the copy
  // in this store's voice.
  let message = "The store didn't load.";
  let details = "Something went wrong on our side. Try again in a moment.";

  if (isRouteErrorResponse(error)) {
    message = error.status === 404 ? "Nothing on this shelf." : `That's a ${error.status}.`;
    details =
      error.status === 404
        ? "The page you asked for doesn't exist — it may have been renamed or removed."
        : error.statusText || details;
  } else if (error instanceof Error) {
    // A backend outage is the common case; say what to do about it.
    const unreachable = /fetch failed|Failed to fetch|ECONNREFUSED|NetworkError/i.test(error.message);
    if (unreachable) {
      message = "We can't reach the store backend.";
      details = "This is on our side, not yours. Reload in a moment — if it keeps happening, tell us.";
    } else if (import.meta.env.DEV) {
      details = error.message;
    }
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-24 text-center">
      <svg viewBox="0 0 48 48" className="mx-auto w-12" aria-hidden>
        <path
          d="M8 30l10-10 8 8 6-6 8 8"
          fill="none"
          stroke="var(--color-hairline)"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="38" cy="30" r="3" fill="var(--color-accent)" />
      </svg>
      <h1 className="mt-6 font-display text-4xl font-extrabold text-ink">{message}</h1>
      <p className="mx-auto mt-3 max-w-[44ch] text-[14px] text-dim">{details}</p>
      <Link to="/" className="btn btn-ghost mt-8">
        back to the store
      </Link>
      {import.meta.env.DEV && error instanceof Error && (
        <pre className="panel mt-10 overflow-x-auto p-4 text-left text-[12px] text-faint">
          <code>{error.stack}</code>
        </pre>
      )}
    </div>
  );
}
