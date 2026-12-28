import type { Route } from "./+types/admin.settings";
import { useEffect, useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import {
  adminExport,
  adminProductsPage,
  adminSettings,
  adminTags,
  adminUpdateSettings,
} from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { STOREFRONT_TABS, hiddenStorefrontTabs, type StorefrontTabId } from "../lib/storefront-tabs";
import { useConfirm, useToast } from "../components/admin-ux";

/** clientLoader on purpose: see admin.tsx — SSR would send no session cookie. */
export async function clientLoader() {
  try {
    const [settings, products, tags] = await Promise.all([
      adminSettings(),
      adminProductsPage({ limit: 200 }),
      adminTags(),
    ]);
    return {
      settings,
      // license products stay out of the featured picker — they are Apps, not assets
      liveProducts: products.rows
        .filter((p) => p.published && !p.appId)
        .map((p) => ({ id: p.id, title: p.title })),
      tags: tags.map((t) => ({ id: t.id, name: t.name })),
      error: false,
    } as const;
  } catch {
    return {
      settings: {} as Record<string, string>,
      liveProducts: [] as { id: number; title: string }[],
      tags: [] as { id: number; name: string }[],
      error: true,
    } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  // Private surface — nothing here belongs in an index.
  return [{ title: "Admin — Settings" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-8 w-40" />
      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="panel rounded-2xl p-6">
          <div className="skeleton h-4 w-40" />
          <div className="skeleton mt-3" style={{ height: 160 }} />
        </div>
        <div className="panel rounded-2xl p-6">
          <div className="skeleton h-4 w-32" />
          <div className="skeleton mt-3 h-10" />
        </div>
      </div>
    </>
  );
}

interface Field {
  key: string;
  label: string;
  kind: "text" | "email" | "number" | "textarea";
  max: number;
  hint: string;
}

const CHECKOUT_FIELDS: Field[] = [
  { key: "payment_instructions", label: "Payment instructions", kind: "textarea", max: 10000, hint: "Shown to buyers at checkout — empty closes checkout." },
  { key: "support_email", label: "Support email", kind: "email", max: 200, hint: "Shown on checkout failures and the buyer's account page — mailto links point here." },
  { key: "order_expiry_days", label: "Order expiry window (days)", kind: "number", max: 3, hint: "How long an unpaid order can wait before cron expires it. 1–365, default 7." },
];

const STOREFRONT_FIELDS: Field[] = [
  { key: "announcement", label: "Announcement strip", kind: "text", max: 160, hint: "Buyer header strip copy. Empty restores the house line: one price per pack · downloads unlock on confirmation." },
];

const POLICY_FIELDS: Field[] = [
  { key: "policies_terms", label: "Terms of service", kind: "textarea", max: 10000, hint: "Published as-is at /policies. Empty means the store ships no terms — write it before launch." },
  { key: "policies_privacy", label: "Privacy policy", kind: "textarea", max: 10000, hint: "Published as-is at /policies." },
  { key: "policies_refund", label: "Refund policy", kind: "textarea", max: 10000, hint: "Published as-is at /policies. Digital-goods case: state what happens for a wrong purchase or a dead download." },
];

const ALL_FIELDS = [...CHECKOUT_FIELDS, ...STOREFRONT_FIELDS, ...POLICY_FIELDS];
// picked with controls, not text inputs; still part of the same draft + save
const CHOICE_KEYS = ["featured_product", "storefront_tags", "app_storefront_tags", "storefront_hidden_tabs"] as const;
const ALL_KEYS = [...ALL_FIELDS.map((f) => f.key), ...CHOICE_KEYS];

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function AdminSettings() {
  const { settings, liveProducts, tags, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  // store visibility applies on toggle (with a confirm); the overlay swipes
  // the switch at once and the loader reconciles.
  const [hiddenOverlay, setHiddenOverlay] = useState<boolean | null>(null);
  const [switchingHidden, setSwitchingHidden] = useState(false);
  const [hiddenError, setHiddenError] = useState<string | null>(null);
  const { show, toast } = useToast();
  const { ask, dialog } = useConfirm();

  // the baseline resets after load AND after save — "Save" must not reseed the
  // form from whatever the failed load's empty value was
  const baseline = settings;
  useEffect(() => {
    setDraft(Object.fromEntries(ALL_KEYS.map((k) => [k, baseline[k] ?? ""])));
  }, [baseline]);

  const changed =
    !error && ALL_KEYS.some((k) => (draft[k] ?? "") !== (baseline[k] ?? ""));

  useEffect(() => {
    if (!changed) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [changed]);

  const emailOk = !draft.support_email || EMAIL_RE.test(draft.support_email.trim());
  const daysOk =
    !draft.order_expiry_days ||
    (draft.order_expiry_days === String(Number.parseInt(draft.order_expiry_days, 10)) &&
      Number.parseInt(draft.order_expiry_days, 10) >= 1 &&
      Number.parseInt(draft.order_expiry_days, 10) <= 365);
  const valid = emailOk && daysOk;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (error || !changed || !valid) return; // a failed load renders an empty form — don't save that over the real value
    setSaving(true);
    setSaveError(null);
    try {
      await adminUpdateSettings(Object.fromEntries(ALL_KEYS.map((k) => [k, draft[k] ?? ""])));
      show("Settings saved");
      revalidator.revalidate();
    } catch (err) {
      setSaveError(friendlyError(err, "Those settings didn't save. Try again."));
    } finally {
      setSaving(false);
    }
  }

  const storeHidden = hiddenOverlay ?? (baseline.store_hidden === "true");

  const toggleHidden = () => {
    const nextHidden = !storeHidden;
    ask({
      title: nextHidden ? "Hide the store?" : "Show the store?",
      body: nextHidden
        ? "Visitors see the coming-soon page instead of the assets and checkout. Signed-in staff still reach the desk."
        : "Visitors can browse the assets and checkout again.",
      confirmLabel: nextHidden ? "Hide store" : "Show store",
      danger: nextHidden,
      action: () => {
        setHiddenError(null);
        setSwitchingHidden(true);
        setHiddenOverlay(nextHidden);
        void (async () => {
          try {
            await adminUpdateSettings({ store_hidden: nextHidden ? "true" : "false" });
            show(nextHidden ? "Store hidden — coming soon is live" : "Store visible");
            revalidator.revalidate();
          } catch (err) {
            setHiddenOverlay(!nextHidden);
            setHiddenError(friendlyError(err, "The store visibility didn't change. Try again."));
          } finally {
            setSwitchingHidden(false);
          }
        })();
      },
    });
  };

  async function downloadExport() {
    setExporting(true);
    setExportError(null);
    try {
      const data = await adminExport();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `ace-stores-export-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
      show("Export downloaded");
    } catch (err) {
      setExportError(friendlyError(err, "Export failed. It's your data — the endpoint owes it to you; try again."));
    } finally {
      setExporting(false);
    }
  }

  const setField = (key: string, value: string) => setDraft((d) => ({ ...d, [key]: value }));

  const activeTagIds = (draft.storefront_tags ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const toggleStoreTag = (id: number) => {
    const next = activeTagIds.includes(id)
      ? activeTagIds.filter((x) => x !== id)
      : [...activeTagIds, id];
    setField("storefront_tags", next.join(","));
  };
  const activeAppTagIds = (draft.app_storefront_tags ?? "")
    .split(",")
    .map(Number)
    .filter((n) => Number.isInteger(n) && n > 0);
  const toggleAppTag = (id: number) => {
    const next = activeAppTagIds.includes(id)
      ? activeAppTagIds.filter((x) => x !== id)
      : [...activeAppTagIds, id];
    setField("app_storefront_tags", next.join(","));
  };
  const hiddenTabs = hiddenStorefrontTabs(draft.storefront_hidden_tabs);
  const toggleTab = (id: StorefrontTabId) => {
    const next = hiddenTabs.includes(id)
      ? hiddenTabs.filter((x) => x !== id)
      : [...hiddenTabs, id];
    setField(
      "storefront_hidden_tabs",
      STOREFRONT_TABS.map((tab) => tab.id)
        .filter((tabId) => next.includes(tabId))
        .join(","),
    );
  };

  return (
    <>
      {toast}
      {dialog}
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Settings</h1>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load settings
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>
            Retry
          </button>
        </p>
      )}

      <form onSubmit={save} className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem] lg:items-start">
        <div className="space-y-6">
          <section className="panel rounded-2xl p-6" aria-labelledby="set-checkout">
            <h2 id="set-checkout" className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
              Checkout
            </h2>
            <p className="mt-1 text-[13px] text-dim">What buyers see when they pay and need help.</p>
            <div className="mt-5 space-y-5">
              <FieldInput f={CHECKOUT_FIELDS[0]} value={draft[CHECKOUT_FIELDS[0].key] ?? ""} onChange={(v) => setField(CHECKOUT_FIELDS[0].key, v)} />
              <div className="grid gap-5 sm:grid-cols-[minmax(0,1fr)_15rem]">
                <FieldInput f={CHECKOUT_FIELDS[1]} value={draft[CHECKOUT_FIELDS[1].key] ?? ""} onChange={(v) => setField(CHECKOUT_FIELDS[1].key, v)} />
                <FieldInput f={CHECKOUT_FIELDS[2]} value={draft[CHECKOUT_FIELDS[2].key] ?? ""} onChange={(v) => setField(CHECKOUT_FIELDS[2].key, v)} />
              </div>
            </div>
          </section>

          <section className="panel rounded-2xl p-6" aria-labelledby="set-policies">
            <h2 id="set-policies" className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
              Policies
            </h2>
            <p className="mt-1 text-[13px] text-dim">Published as-is at /policies.</p>
            <div className="mt-5 space-y-5">
              {POLICY_FIELDS.map((f) => (
                <FieldInput key={f.key} f={f} value={draft[f.key] ?? ""} onChange={(v) => setField(f.key, v)} />
              ))}
            </div>
          </section>

          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-hairline bg-panel2 px-4 py-3">
            <button type="submit" className="btn btn-primary" disabled={saving || !changed || error || !valid} data-busy={saving || undefined}>
              {saving ? "Saving…" : "Save"}
            </button>
            {/* always-mounted live region so SRs reliably announce the text change */}
            <span className="label-caps" role="status">
              {saving
                ? "saving — don't close this tab…"
                : !emailOk
                  ? "that email doesn't parse"
                  : !daysOk
                    ? "expiry needs a whole number of days, 1–365"
                    : changed
                      ? "unsaved changes"
                      : ""}
            </span>
            {saveError && (
              <span className="text-[13px] text-danger" role="alert">{saveError}</span>
            )}
          </div>
        </div>

        <aside className="space-y-6">
          <section className="panel rounded-2xl p-6" aria-labelledby="set-store-hidden-label">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div className="min-w-0">
                <h2 id="set-store-hidden-label" className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
                  Storefront
                </h2>
                <span className="label-caps mt-2 block">
                  {storeHidden ? "store hidden — coming soon is live" : "store visible"}
                </span>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={storeHidden}
                aria-labelledby="set-store-hidden-label"
                disabled={switchingHidden || error}
                data-busy={switchingHidden || undefined}
                className={`inline-flex h-6 w-11 shrink-0 items-center rounded-full border px-0.5 transition-colors ${
                  storeHidden ? "justify-end border-accent bg-accent" : "justify-start border-hairline bg-ground"
                }`}
                onClick={toggleHidden}
              >
                <span
                  aria-hidden="true"
                  className={`h-4 w-4 rounded-full transition-colors ${storeHidden ? "bg-ground" : "bg-dim"}`}
                />
              </button>
            </div>
            <p className="mt-3 text-[13.5px] text-dim">
              Hidden shows visitors a coming-soon page with the ACE Stores logo and a tiny admin sign-in
              link. Signed-in admins still reach the desk.
            </p>
            {hiddenError && (
              <p className="mt-2 text-[13px] text-danger" role="alert">{hiddenError}</p>
            )}
            <div className="mt-5 space-y-5 border-t border-hairline pt-5">
              <div className="min-w-0">
                <span id="set-storefront-tabs" className="label-caps">Storefront tabs</span>
                <div
                  className="mt-2 flex flex-wrap gap-2"
                  role="group"
                  aria-labelledby="set-storefront-tabs"
                >
                  {STOREFRONT_TABS.map((tab) => {
                    const shown = !hiddenTabs.includes(tab.id);
                    return (
                      <label key={tab.id} className="chip cursor-pointer" data-on={shown}>
                        <input
                          type="checkbox"
                          checked={shown}
                          className="sr-only"
                          onChange={() => toggleTab(tab.id)}
                        />
                        {tab.label}
                      </label>
                    );
                  })}
                </div>
                <span className="mt-1.5 block max-w-[64ch] text-[13px] text-dim">
                  Tabs shown in the buyer header. Unchecked tabs stay reachable by URL.
                </span>
              </div>
              {STOREFRONT_FIELDS.map((f) => (
                <FieldInput key={f.key} f={f} value={draft[f.key] ?? ""} onChange={(v) => setField(f.key, v)} />
              ))}
              <div className="min-w-0">
                <label className="label-caps" htmlFor="set-featured_product">Featured product</label>
                <select
                  id="set-featured_product"
                  className="field mt-2 w-full"
                  value={draft.featured_product ?? ""}
                  onChange={(e) => setField("featured_product", e.target.value)}
                >
                  <option value="">Automatic — first live pack with a preview</option>
                  {liveProducts.map((p) => (
                    <option key={p.id} value={String(p.id)}>
                      {p.title}
                    </option>
                  ))}
                </select>
                <span className="mt-1.5 block max-w-[64ch] text-[13px] text-dim">
                  The pack shown in the landing page hero. Only live products can be featured; if the
                  chosen product goes back to draft, the automatic pick is used.
                </span>
              </div>
              <div className="min-w-0">
                <span id="set-storefront-tags" className="label-caps">Asset tags</span>
                <div
                  className="mt-2 flex flex-wrap gap-2"
                  role="group"
                  aria-labelledby="set-storefront-tags"
                >
                  {tags.map((t) => {
                    const on = activeTagIds.includes(t.id);
                    return (
                      <label key={t.id} className="chip cursor-pointer" data-on={on}>
                        <input
                          type="checkbox"
                          checked={on}
                          className="sr-only"
                          onChange={() => toggleStoreTag(t.id)}
                        />
                        {t.name}
                      </label>
                    );
                  })}
                  {tags.length === 0 && (
                    <span className="label-caps text-dim">no tags yet — create some on the tags page</span>
                  )}
                </div>
                <span className="mt-1.5 block max-w-[64ch] text-[13px] text-dim">
                  Tags shown as filter chips on the assets page and in the buyer&apos;s library.
                  Empty shows no tag chips.
                </span>
              </div>
              <div className="min-w-0">
                <span id="set-app-storefront-tags" className="label-caps">App tags</span>
                <div
                  className="mt-2 flex flex-wrap gap-2"
                  role="group"
                  aria-labelledby="set-app-storefront-tags"
                >
                  {tags.map((t) => {
                    const on = activeAppTagIds.includes(t.id);
                    return (
                      <label key={t.id} className="chip cursor-pointer" data-on={on}>
                        <input
                          type="checkbox"
                          checked={on}
                          className="sr-only"
                          onChange={() => toggleAppTag(t.id)}
                        />
                        {t.name}
                      </label>
                    );
                  })}
                  {tags.length === 0 && (
                    <span className="label-caps text-dim">no tags yet — create some on the tags page</span>
                  )}
                </div>
                <span className="mt-1.5 block max-w-[64ch] text-[13px] text-dim">
                  Tags shown as filter chips on the apps page. Empty shows no tag chips.
                </span>
              </div>
            </div>
          </section>

          <section className="panel rounded-2xl p-6" aria-labelledby="set-export">
            <h2 id="set-export" className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
              Data export
            </h2>
            <p className="mt-2 text-[13.5px] text-dim">
              Orders, products, users, and settings in one JSON file — the store's whole
              business record, minus auth secrets. Download before risky changes.
            </p>
            {!error && (
              <button
                type="button"
                className="btn btn-ghost mt-4"
                disabled={exporting}
                data-busy={exporting || undefined}
                onClick={() =>
                  ask({
                    title: "Prepare a full export?",
                    body: "One JSON file with orders, products, users, and settings. It may take a moment.",
                    confirmLabel: "Download",
                    action: () => void downloadExport(),
                  })
                }
              >
                {exporting ? "Preparing…" : "download full export"}
              </button>
            )}
            {exportError && (
              <p className="mt-2 text-[13px] text-danger" role="alert">{exportError}</p>
            )}
          </section>
        </aside>
      </form>
    </>
  );
}

function FieldInput({ f, value, onChange }: { f: Field; value: string; onChange: (value: string) => void }) {
  return (
    <div className="min-w-0">
      <label className="label-caps" htmlFor={`set-${f.key}`}>{f.label}</label>
      {f.kind === "textarea" ? (
        <textarea
          id={`set-${f.key}`}
          className="field mt-2 h-40 w-full"
          value={value}
          maxLength={f.max}
          onChange={(e) => onChange(e.target.value)}
        />
      ) : (
        <input
          id={`set-${f.key}`}
          className="field mt-2"
          type={f.kind === "email" ? "email" : "text"}
          inputMode={f.kind === "number" ? "numeric" : undefined}
          value={value}
          maxLength={f.max}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
      <span className="mt-1.5 block max-w-[64ch] text-[13px] text-dim">{f.hint}</span>
    </div>
  );
}
