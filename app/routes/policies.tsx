import type { Route } from "./+types/policies";
import { Link, useLoaderData } from "react-router";
import { useState } from "react";
import { settings } from "../lib/api";
import { Shell } from "../components/Shell";
import { Markdown } from "../components/Markdown";
import { abs, pageMeta } from "../lib/seo";
import logoMain from "../../assets/Logo/ACE-Stores-logo-white.png";

export async function loader({ request }: Route.LoaderArgs) {
  // no error swallowing: a missing backend must read as an error, not as
  // "we have no policies"
  return { config: await settings(request) };
}

export function meta({}: Route.MetaArgs) {
  return pageMeta({
    title: "Store policies — ACE Stores",
    description:
      "ACE Stores terms of service, privacy policy and refund policy: the terms that govern every pack, payment and download.",
    image: abs(logoMain),
  });
}

const SECTIONS = [
  { key: "policies_terms", title: "Terms of service", tab: "terms" },
  { key: "policies_privacy", title: "Privacy policy", tab: "privacy" },
  { key: "policies_refund", title: "Refund policy", tab: "refund" },
] as const;

type Tab = (typeof SECTIONS)[number]["tab"];

/** Legal copy is the store's own, set from the admin desk — the page presents
 *  what exists and never invents a fallback policy. */
export default function Policies() {
  const { config } = useLoaderData<typeof loader>();
  const available = SECTIONS.filter((s) => Boolean(config[s.key]));
  const [tab, setTab] = useState<Tab>((available[0]?.tab ?? "terms") as Tab);

  return (
    <Shell>
      <div className="mx-auto max-w-[72rem]">
        <h1 className="font-display text-4xl font-extrabold tracking-[-0.02em] text-ink uppercase">
          Store policies
        </h1>

        {available.length === 0 ? (
          <div className="panel mt-8 max-w-2xl rounded-2xl px-6 py-12">
            <p className="max-w-[50ch] text-[14.5px] leading-relaxed text-dim">
              No policies are published yet. Before the first sale lands this page carries
              the store's terms, privacy, and refund text.
            </p>
          </div>
        ) : (
          <>
            <div className="mt-6 flex flex-wrap gap-2" role="group" aria-label="Policies">
              {available.map((s) => (
                <button
                  key={s.tab}
                  type="button"
                  id={`tab-${s.tab}`}
                  aria-pressed={tab === s.tab}
                  className="chip"
                  data-on={tab === s.tab || undefined}
                  onClick={() => setTab(s.tab)}
                >
                  {s.title}
                </button>
              ))}
            </div>

            {/* Every section ships in the HTML so crawlers and search engines
                read all of it; the inactive ones are hidden with CSS only. */}
            {available.map((s) => (
              <section
                key={s.tab}
                id={`policy-${s.tab}`}
                aria-labelledby={`policy-title-${s.tab}`}
                hidden={tab !== s.tab}
                className="mt-8"
              >
                <h2 id={`policy-title-${s.tab}`} className="font-display text-2xl font-bold text-ink">
                  {s.title}
                </h2>
                <Markdown source={config[s.key] ?? null} className="mt-4 max-w-[68ch]" />
              </section>
            ))}
          </>
        )}

        <p className="mt-16 text-[13.5px] text-dim">
          Questions about any of this — <Link to="/account" className="text-accent-text">your account page</Link>{" "}
          carries the support contact.
        </p>
      </div>
    </Shell>
  );
}
