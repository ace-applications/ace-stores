import type { Route } from "./+types/apps.$appId";
import { Link, useLoaderData, useNavigate } from "react-router";
import { formatPrice } from "../data/products";
import { fetchApp, settings, type AppShape, type ProductShape } from "../lib/api";
import { curatedTagIds, visibleCuratedTags } from "../lib/storefront-tags";
import { errorStatus } from "../lib/errors";
import { featureLabel } from "../lib/features";
import { abs, clamp, pageMeta } from "../lib/seo";
import logoMain from "../../assets/Logo/ACE-Stores-logo-white.png";
import { AppMonogram } from "../components/AppMonogram";
import { Markdown } from "../components/Markdown";
import { useStore } from "../lib/store";

interface AppRouteData {
  app?: AppShape;
  purchasable?: boolean;
  visibleTags?: { id: number; name: string }[];
}

export async function loader({ params, request }: Route.LoaderArgs) {
  let app: AppShape;
  try {
    app = await fetchApp(params.appId);
  } catch (err) {
    if (errorStatus(err) === 404) throw new Response("App not found", { status: 404 });
    throw err;
  }
  const { payment_instructions, app_storefront_tags } = await settings(request).catch(
    () => ({}) as { payment_instructions?: string; app_storefront_tags?: string },
  );
  const visibleTags = visibleCuratedTags(app.tags, curatedTagIds(app_storefront_tags));
  return { app, purchasable: Boolean(payment_instructions?.trim()), visibleTags };
}

export function meta({ matches }: Route.MetaArgs) {
  const match = matches.find((m) => m?.id === "routes/apps.$appId");
  const data = match && "loaderData" in match ? (match.loaderData as AppRouteData) : undefined;
  const app = data?.app;
  const title = app ? `${app.name} — app | ACE Stores` : "ACE Stores";
  const description = app
    ? clamp(
        app.description?.trim() ||
          `${app.name}: a desktop app by ACE with Free or Pro licensing where available.`,
        160,
      )
    : "Apps made by ACE.";
  const image = app ? abs(`/apps/${app.appId}/cover`) : abs(logoMain);

  const metas: Route.MetaDescriptors = pageMeta({
    title,
    description,
    image,
  });

  if (app) {
    const url = abs(`/apps/${app.appId}`);
    const offers = app.tiers.map((tier) => ({
      "@type": "Offer",
      name:
        tier.grantsTier === "pro" ? "Pro" : tier.grantsTier === "free" ? "Free" : tier.title,
      price: tier.price,
      priceCurrency: "EGP",
      url,
      ...(tier.price === 0 || data?.purchasable
        ? { availability: "https://schema.org/InStock" }
        : {}),
    }));
    metas.push({
      "script:ld+json": {
        "@context": "https://schema.org",
        "@graph": [
          {
            "@type": "SoftwareApplication",
            name: app.name,
            description: app.description ?? `${app.name} by ACE`,
            applicationCategory: "MultimediaApplication",
            brand: { "@type": "Brand", name: "ACE" },
            image: [abs(`/apps/${app.appId}/cover`)],
            ...(offers.length > 0 ? { offers } : {}),
          },
          {
            "@type": "BreadcrumbList",
            itemListElement: [
              { "@type": "ListItem", position: 1, name: "Home", item: abs("/") },
              { "@type": "ListItem", position: 2, name: "Apps", item: abs("/apps") },
              { "@type": "ListItem", position: 3, name: app.name, item: url },
            ],
          },
        ],
      },
    });
  }

  return metas;
}

function tierOrder(tier: ProductShape): number {
  return tier.grantsTier === "free" ? 0 : tier.grantsTier === "pro" ? 1 : 2;
}

export default function AppDetail() {
  const { app, visibleTags } = useLoaderData<typeof loader>();
  const navigate = useNavigate();
  const { addToCart, cart, inLibrary, hydrated } = useStore();
  const tiers = [...app.tiers].sort((a, b) => tierOrder(a) - tierOrder(b));
  const hasFree = tiers.some((t) => t.grantsTier === "free");
  const hasPro = tiers.some((t) => t.grantsTier === "pro");
  const tierBadge =
    hasFree && hasPro
      ? "ACE app · Free and Pro"
      : hasPro
        ? "ACE app · Pro"
        : hasFree
          ? "ACE app · Free"
          : "ACE app";

  return (
    <div className="mx-auto max-w-6xl px-4 pt-8 sm:px-6">
      <Link to="/apps" className="label-caps hover:!text-accent-text">
        apps
      </Link>

      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-[clamp(2rem,4vw,3.2rem)] leading-tight font-extrabold tracking-[-0.02em] text-ink uppercase">
          {app.name}
        </h1>
        <span className="label-caps">{tierBadge}</span>
      </div>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[7fr_5fr]">
        <section className="order-2 min-w-0 lg:order-1">
          <div
            className={`mx-auto max-w-md overflow-hidden rounded-2xl lg:max-w-none ${
              app.thumbnailUrl ? "" : "hidden lg:block"
            }`}
          >
            {app.thumbnailUrl ? (
              <img
                src={app.thumbnailUrl}
                alt={`${app.name} cover`}
                className="block aspect-square w-full rounded-2xl border border-hairline object-cover"
              />
            ) : (
              <AppMonogram
                name={app.name}
                className="aspect-[4/3] w-full rounded-2xl border border-hairline"
              />
            )}
          </div>
          {app.description?.trim() ? (
            <Markdown source={app.description} className="mt-6 max-w-[68ch]" />
          ) : null}
          {visibleTags.length > 0 && (
            <div
              className="mt-6 flex flex-wrap items-center gap-1.5"
              role="group"
              aria-label="App tags"
            >
              {visibleTags.map((t) => (
                <Link key={t.id} to={`/apps?tag=${t.id}`} className="chip">
                  {t.name}
                </Link>
              ))}
            </div>
          )}
        </section>

        <aside className="order-1 min-w-0 lg:order-2">
          {tiers.length > 0 ? (
            <div className="grid gap-4">
              {tiers.map((tier) => {
                const tierName =
                  tier.grantsTier === "pro"
                    ? "Pro"
                    : tier.grantsTier === "free"
                      ? "Free"
                      : tier.title;
                const features = tier.grantsTier === "pro" ? app.proFeatures : app.freeFeatures;
                const owned = hydrated && inLibrary(tier.id);
                const inCart = hydrated && cart.includes(String(tier.id));
                const lowerTitle = tier.title.trim().toLowerCase();
                const lowerName = app.name.trim().toLowerCase();
                const showTitle =
                  lowerTitle !== lowerName && lowerTitle !== `${lowerName} ${tierName.toLowerCase()}`;
                return (
                  <article key={tier.id} className="panel-raised rounded-2xl p-6">
                    <div className="flex flex-wrap items-baseline justify-between gap-3">
                      <h2 className="font-display text-2xl font-extrabold tracking-[-0.01em] text-ink uppercase">
                        {tierName}
                      </h2>
                      {tier.price > 0 && (
                        <span className="font-display text-3xl font-extrabold price-display text-ink">
                          {formatPrice(tier.price)}
                        </span>
                      )}
                    </div>
                    {showTitle && <div className="label-caps mt-1">{tier.title}</div>}

                    {features.length > 0 && (
                      <ul className="mt-4 space-y-2 border-t border-hairline pt-4">
                        {features.map((feature) => (
                          <li key={feature} className="flex items-start gap-2.5 text-[14px] text-ink">
                            <svg
                              width="14"
                              height="14"
                              viewBox="0 0 16 16"
                              className="mt-1 shrink-0 text-dim"
                              aria-hidden
                            >
                              <path
                                d="M3.5 8.5 6.5 11.5 12.5 4.5"
                                fill="none"
                                stroke="currentColor"
                                strokeWidth="1.6"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                              />
                            </svg>
                            <span className="min-w-0 break-words">{featureLabel(feature)}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    <div className="mt-4 border-t border-hairline pt-4 text-[13px] leading-relaxed text-dim">
                      {tier.files.length > 0 ? (
                        <>
                          Includes download:{" "}
                          <span className="text-ink">
                            {tier.files.map((f) => f.name).join(", ")}
                          </span>
                          . Downloads unlock in your library after purchase.
                        </>
                      ) : (
                        <>License activates in the app — sign in with your ACE account.</>
                      )}
                    </div>

                    {!hydrated ? (
                      <button type="button" className="btn btn-accent mt-4 w-full" disabled>
                        checking…
                      </button>
                    ) : owned ? (
                      <Link to="/library" className="btn btn-accent mt-4 w-full">
                        in your library — open
                      </Link>
                    ) : inCart ? (
                      <Link to="/checkout" className="btn btn-accent mt-4 w-full">
                        in cart — checkout
                      </Link>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-accent mt-4 w-full"
                        onClick={() => {
                          addToCart(String(tier.id));
                          if (tier.grantsTier === "free") navigate("/checkout");
                        }}
                      >
                        {tier.grantsTier === "free" ? "get free" : "add to cart"}
                      </button>
                    )}
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="panel rounded-2xl px-6 py-12 text-center">
              <p className="font-display text-2xl font-bold text-ink">Not on sale yet.</p>
              <p className="mx-auto mt-2 max-w-[42ch] text-[14px] text-dim">
                No tiers of {app.name} are published right now. Check back soon.
              </p>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
