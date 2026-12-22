import { useEffect, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useRevalidator } from "react-router";
import {
  adminCreateApp,
  adminCreateProduct,
  adminCreateTag,
  adminDeleteProduct,
  adminPresign,
  adminSetAppTags,
  adminUpdateApp,
  adminUpdateProduct,
  type AdminApp,
  type AdminAppBody,
  type AdminAppProduct,
  type AdminTag,
} from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { featureKey, featureLabel } from "../lib/features";
import { useToast } from "./admin-ux";
import { uploadToBucket } from "./ProductEditor";

const lines = (text: string) =>
  text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

/** Default callback for ACE desktop apps (see @ace/authorizer-sdk). */
const DEFAULT_REDIRECT = "ace-auth://callback";

const H2 = "font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase";
const HINT = "mt-1 block text-[12.5px] leading-snug text-dim";

/** One feature list field with a live preview of the labels buyers will see. */
function FeatureField({
  id,
  label,
  hint,
  placeholder,
  value,
  onChange,
  action,
}: {
  id: string;
  label: string;
  hint: string;
  placeholder: string;
  value: string;
  onChange: (next: string) => void;
  action?: React.ReactNode;
}) {
  const rows = lines(value);
  const shown = rows.slice(0, 6).map(featureLabel);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <label className="label-caps" htmlFor={id}>
          {label}
        </label>
        {action}
      </div>
      <textarea
        id={id}
        className="field mt-2 h-32"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
      />
      <span className={`${HINT} sm:min-h-[2.5em]`}>{hint}</span>
      {rows.length > 0 && (
        <div className="mt-3 border-t border-hairline pt-3">
          <span className="label-caps text-dim">Buyers see</span>
          <ul className="mt-2 space-y-1">
            {shown.map((text, i) => (
              <li key={`${i}-${text}`} className="flex items-start gap-2 text-[13.5px] text-ink">
                <svg
                  width="13"
                  height="13"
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
                <span className="min-w-0 break-words">{text}</span>
              </li>
            ))}
            {rows.length > 6 && (
              <li className="text-[12.5px] text-dim">and {rows.length - 6} more</li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

/** Editor for one desktop app — create mode (`app = null`) or edit mode.
 *  License products for this app are created, edited, and deleted here. */
export function AppEditor({
  app,
  tags,
  creating,
}: {
  app: AdminApp | null;
  tags: AdminTag[];
  creating: boolean;
}) {
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const { show, toast } = useToast();
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [savingTags, setSavingTags] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);

  const [appId, setAppId] = useState(app?.appId ?? "");
  const [name, setName] = useState(app?.name ?? "");
  const [description, setDescription] = useState(app?.description ?? "");
  const [freeFeatures, setFreeFeatures] = useState((app?.freeFeatures ?? []).join("\n"));
  const [proFeatures, setProFeatures] = useState((app?.proFeatures ?? []).join("\n"));
  const [redirects, setRedirects] = useState(
    (app?.allowedRedirects ?? [DEFAULT_REDIRECT]).join("\n"),
  );
  const [graceHours, setGraceHours] = useState(String(app?.offlineGraceHours ?? 24));
  const [status, setStatus] = useState<"active" | "inactive">(app?.status ?? "active");

  const [tagIds, setTagIds] = useState<number[]>(() => app?.tags.map((t) => t.id) ?? []);
  const [newTag, setNewTag] = useState("");

  // license product editor (free/pro) managed on this page
  const [licenseTier, setLicenseTier] = useState<"free" | "pro" | null>(null);
  const [licenseTitle, setLicenseTitle] = useState("");
  const [licensePrice, setLicensePrice] = useState("");
  const [licensePublished, setLicensePublished] = useState(false);
  const [licenseSaving, setLicenseSaving] = useState(false);
  const [licenseCreating, setLicenseCreating] = useState<"free" | "pro" | null>(null);
  const [licenseDeleting, setLicenseDeleting] = useState<number | null>(null);
  const [licenseError, setLicenseError] = useState<string | null>(null);

  const coverInput = useRef<HTMLInputElement>(null);
  const coverKey = app?.thumbnailKey ?? null;
  const coverUrl = app?.thumbnailUrl ?? null;

  useEffect(() => {
    if (app) {
      setAppId(app.appId);
      setName(app.name);
      setDescription(app.description ?? "");
      setFreeFeatures(app.freeFeatures.join("\n"));
      setProFeatures(app.proFeatures.join("\n"));
      setRedirects(app.allowedRedirects.join("\n"));
      setGraceHours(String(app.offlineGraceHours));
      setStatus(app.status);
      setLicenseTier(null);
      setLicenseError(null);
    } else {
      setAppId("");
      setName("");
      setDescription("");
      setFreeFeatures("");
      setProFeatures("");
      setRedirects(DEFAULT_REDIRECT);
      setGraceHours("24");
      setStatus("active");
      setLicenseTier(null);
      setLicenseError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when switching rows
  }, [app?.id]);

  const tagSig = app ? app.tags.map((t) => t.id).sort((a, b) => a - b).join(",") : "";
  useEffect(() => {
    if (savingTags) return;
    setTagIds(tagSig ? tagSig.split(",").map(Number) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by id + tag signature
  }, [app?.id, tagSig]);

  const grace = Number(graceHours);
  const graceOk = Number.isInteger(grace) && grace >= 1 && grace <= 720;
  const idOk = creating ? /^[a-z0-9.-]{3,100}$/.test(appId.trim()) : true;
  const idInvalid = creating && appId.trim() !== "" && !idOk;
  const saveable = name.trim() !== "" && idOk && graceOk;

  const dirty =
    !creating &&
    app !== null &&
    (name !== app.name ||
      description !== (app.description ?? "") ||
      freeFeatures !== app.freeFeatures.join("\n") ||
      proFeatures !== app.proFeatures.join("\n") ||
      redirects !== app.allowedRedirects.join("\n") ||
      graceHours !== String(app.offlineGraceHours) ||
      status !== app.status);

  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (confirm("Unsaved changes — leave this app anyway?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  const freeRows = lines(freeFeatures);
  const proKeys = new Set(lines(proFeatures).map(featureKey));
  const proMissing = freeRows.filter((row) => !proKeys.has(featureKey(row)));

  function addFreeToPro() {
    if (proMissing.length === 0) return;
    setProFeatures([...lines(proFeatures), ...proMissing].join("\n"));
  }

  const productFor = (tier: "free" | "pro"): AdminAppProduct | undefined =>
    app?.products.find((p) => p.grantsTier === tier);

  const licensePriceOk =
    licensePrice.trim() !== "" &&
    Number.isFinite(Number(licensePrice)) &&
    Number(licensePrice) >= 0 &&
    Number(licensePrice) <= 1e6;

  function openLicense(tier: "free" | "pro") {
    const p = productFor(tier);
    setLicenseTier(tier);
    setLicenseError(null);
    setLicenseTitle(p?.title ?? (app ? `${app.name} ${tier === "pro" ? "Pro" : "Free"}` : ""));
    setLicensePrice(String(p?.price ?? 0));
    setLicensePublished(p?.published ?? true);
  }

  function closeLicense() {
    if (licenseSaving) return;
    setLicenseTier(null);
    setLicenseError(null);
  }

  async function createLicense(tier: "free" | "pro") {
    if (!app) return;
    setLicenseError(null);
    setLicenseCreating(tier);
    try {
      await adminCreateProduct({
        title: `${app.name} ${tier === "pro" ? "Pro" : "Free"}`,
        price: 0,
        published: false,
        appId: app.appId,
        grantsTier: tier,
      });
      show(`${tier === "pro" ? "Pro" : "Free"} license created`);
      revalidator.revalidate();
    } catch (err) {
      setLicenseError(friendlyError(err, "Couldn't create the license product."));
    } finally {
      setLicenseCreating(null);
    }
  }

  async function saveLicense() {
    if (!app || !licenseTier) return;
    const p = productFor(licenseTier);
    if (!p) return;
    setLicenseError(null);
    setLicenseSaving(true);
    try {
      await adminUpdateProduct(p.id, {
        title: licenseTitle.trim(),
        price: Math.trunc(Number(licensePrice) || 0),
        published: licensePublished,
      });
      show("License saved");
      setLicenseTier(null);
      revalidator.revalidate();
    } catch (err) {
      setLicenseError(friendlyError(err, "That didn't save. Try again."));
    } finally {
      setLicenseSaving(false);
    }
  }

  async function deleteLicense(p: AdminAppProduct) {
    if (!confirm("Delete this license product? Orders that already bought it will block the delete.")) return;
    setLicenseError(null);
    setLicenseDeleting(p.id);
    try {
      await adminDeleteProduct(p.id);
      if (licenseTier === p.grantsTier) setLicenseTier(null);
      show("License deleted");
      revalidator.revalidate();
    } catch (err) {
      setLicenseError(friendlyError(err, "Couldn't delete the license product."));
    } finally {
      setLicenseDeleting(null);
    }
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!saveable) return;
    setError(null);
    const body: AdminAppBody = {
      name: name.trim(),
      description: description.trim() || null,
      freeFeatures: freeRows,
      proFeatures: lines(proFeatures),
      allowedRedirects: lines(redirects),
      status,
      offlineGraceHours: grace,
    };
    if (creating) {
      setSaving(true);
      try {
        const created = await adminCreateApp({ ...body, appId: appId.trim() });
        navigate(`/admin/apps/${created.id}`);
      } catch (err) {
        setError(friendlyError(err, "Couldn't create the app."));
        setSaving(false);
      }
      return;
    }
    setSaving(true);
    try {
      await adminUpdateApp(app!.id, body);
      show("Saved");
      revalidator.revalidate();
    } catch (err) {
      setError(friendlyError(err, "That didn't save. Try again."));
    } finally {
      setSaving(false);
    }
  }

  function uploadCover(f: File) {
    setCoverError(null);
    setUploading(true);
    void (async () => {
      try {
        const pres = await adminPresign({
          kind: "thumbnail",
          fileName: f.name,
          contentType: f.type || "image/png",
        });
        await uploadToBucket(pres.uploadUrl, f, pres.contentType, () => {});
        await adminUpdateApp(app!.id, { thumbnailKey: pres.key });
        show("Cover updated");
        revalidator.revalidate();
      } catch (err) {
        setCoverError(friendlyError(err, "Cover upload failed. Nothing changed — try again."));
      } finally {
        setUploading(false);
      }
    })();
  }

  function toggleTag(tid: number, checked: boolean) {
    if (savingTags || addingTag) return;
    const prev = tagIds;
    const next = checked ? [...tagIds, tid] : tagIds.filter((x) => x !== tid);
    setTagIds(next);
    setTagError(null);
    setSavingTags(true);
    void (async () => {
      try {
        await adminSetAppTags(app!.id, next);
        show("Tags saved");
        revalidator.revalidate();
      } catch (err) {
        setTagIds(prev);
        setTagError(friendlyError(err, "That tag didn't save. Try again."));
      } finally {
        setSavingTags(false);
      }
    })();
  }

  function addTag() {
    const n = newTag.trim();
    if (!n || addingTag) return;
    setTagError(null);
    setAddingTag(true);
    void (async () => {
      try {
        const tag = await adminCreateTag({ name: n });
        const next = [...tagIds, tag.id];
        setTagIds(next);
        await adminSetAppTags(app!.id, next);
        setNewTag("");
        show(`Tagged "${n}"`);
        revalidator.revalidate();
      } catch (err) {
        setTagError(friendlyError(err, "That tag didn't save. Try again."));
      } finally {
        setAddingTag(false);
      }
    })();
  }

  return (
    <>
      {toast}
      <div className={creating ? "max-w-2xl" : "grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"}>
        <form onSubmit={(e) => void save(e)} className="min-w-0 space-y-6">
          <section className="panel rounded-2xl p-6">
            <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
              <div className="min-w-0">
                <h2 className={H2}>Details</h2>
                <p className="mt-1 text-[13px] leading-snug text-dim">
                  Shown on the Apps page and the app page.
                </p>
              </div>
              <div>
                <span className="label-caps block" id="app-status-label">
                  Status
                </span>
                <div
                  className="mt-2 flex flex-wrap gap-2"
                  role="group"
                  aria-labelledby="app-status-label"
                >
                  {(["active", "inactive"] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      className="chip"
                      data-on={status === s}
                      aria-pressed={status === s}
                      onClick={() => setStatus(s)}
                    >
                      {s === "active" ? "Active — live in Apps" : "Inactive — hidden"}
                    </button>
                  ))}
                </div>
                <span className={`${HINT} max-w-[30ch]`}>
                  {status === "active"
                    ? "Shown in Apps. Buyers can sign in."
                    : "Hidden from Apps. Sign-in is blocked."}
                </span>
              </div>
            </div>

            <div className="mt-5 space-y-4">
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
                <div className="min-w-0">
                  <label className="label-caps" htmlFor="app-name">
                    Name
                  </label>
                  <input
                    id="app-name"
                    className="field mt-2"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                    maxLength={200}
                    placeholder="ACE Audio Leveler"
                  />
                </div>
                <div className="min-w-0">
                  <label className="label-caps" htmlFor="app-id">
                    App id
                  </label>
                  <input
                    id="app-id"
                    className="field mt-2"
                    value={appId}
                    onChange={(e) => setAppId(e.target.value)}
                    readOnly={!creating}
                    required
                    maxLength={100}
                    pattern="[a-z0-9.-]+"
                    placeholder="ace.audio-leveler"
                  />
                  <span
                    className={
                      idInvalid ? "mt-1 block text-[12.5px] leading-snug text-danger" : HINT
                    }
                  >
                    {creating
                      ? idInvalid
                        ? "Use 3 to 100 lowercase letters, digits, dots, or dashes."
                        : "The app and its products use this id. You can't change it later."
                      : "Fixed — the app and its products use this id."}
                  </span>
                </div>
              </div>

              <div>
                <label className="label-caps" htmlFor="app-desc">
                  Description
                </label>
                <textarea
                  id="app-desc"
                  className="field mt-2 h-28"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  maxLength={5000}
                  placeholder="What the app does"
                />
                <span className={HINT}>Shown on the app page. Markdown is allowed.</span>
              </div>
            </div>
          </section>

          <section className="panel rounded-2xl p-6">
            <h2 className={H2}>Features</h2>
            <p className="mt-1 max-w-[70ch] text-[13px] leading-snug text-dim">
              The feature lists on the Free and Pro cards in the store. Write one feature per
              line. The store shows the text before “|”. The app checks the key after “|”. A key
              alone also works: peak_normalization shows as “Peak normalization”.
            </p>
            <div className="mt-5 grid gap-5 sm:grid-cols-2">
              <FeatureField
                id="app-free"
                label="Free features"
                value={freeFeatures}
                onChange={setFreeFeatures}
                placeholder={"Peak normalising | peak_normalization\nbroadcast_presets"}
                hint="List what the Free plan includes."
              />
              <FeatureField
                id="app-pro"
                label="Pro features"
                value={proFeatures}
                onChange={setProFeatures}
                placeholder={"Auto gain | auto_gain\npro.automation"}
                hint="List every Free feature here too, so Pro buyers keep them."
                action={
                  freeRows.length > 0 && (
                    <button
                      type="button"
                      onClick={addFreeToPro}
                      disabled={proMissing.length === 0}
                      className="text-[12px] font-semibold text-ink underline underline-offset-4 hover:text-accent-text disabled:text-dim disabled:no-underline"
                    >
                      {proMissing.length === 0 ? "Free features included" : "Copy Free features"}
                    </button>
                  )
                }
              />
            </div>
          </section>

          <section className="panel rounded-2xl p-6">
            <h2 className={H2}>Desktop sign-in</h2>
            <p className="mt-1 max-w-[70ch] text-[13px] leading-snug text-dim">
              How the app signs a buyer in through the store. Set this once when you create the
              app.
            </p>
            <div className="mt-5 grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <div className="min-w-0">
                <label className="label-caps" htmlFor="app-redirects">
                  Allowed redirects
                </label>
                <textarea
                  id="app-redirects"
                  className="field mt-2 h-24"
                  value={redirects}
                  onChange={(e) => setRedirects(e.target.value)}
                  placeholder={DEFAULT_REDIRECT}
                />
                <span className={HINT}>
                  Where the store sends the buyer after sign-in. The store refuses any other
                  address, so sign-in codes stay safe. ACE apps use ace-auth://callback — keep
                  that line unless your app uses a different one. One per line. Local test
                  callbacks on http://127.0.0.1 always work.
                </span>
              </div>
              <div className="min-w-0">
                <label className="label-caps" htmlFor="app-grace">
                  Offline grace (hours)
                </label>
                <input
                  id="app-grace"
                  className="field mt-2 tnum"
                  type="number"
                  min={1}
                  max={720}
                  value={graceHours}
                  onChange={(e) => setGraceHours(e.target.value)}
                />
                <span className={HINT}>
                  How long a licence works without internet before the app must check again.
                  1–720, default 24.
                </span>
                {!graceOk && (
                  <p className="mt-2 text-[12.5px] text-danger" role="alert">
                    Use a whole number from 1 to 720.
                  </p>
                )}
              </div>
            </div>
          </section>

          {error && (
            <p className="text-[13px] text-danger" role="alert">
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving || !saveable || (!creating && !dirty)}
              data-busy={saving || undefined}
            >
              {creating ? (saving ? "Creating…" : "Create app") : saving ? "Saving…" : "Save changes"}
            </button>
            {dirty && <span className="label-caps text-dim">unsaved changes</span>}
          </div>
        </form>

        {!creating && app && (
          <aside className="min-w-0 space-y-6">
            <section className="panel rounded-2xl p-6">
              <h2 className={H2}>License products</h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                The Free and Pro cards on the app page come from these products. Add, edit, or
                delete them here. Other asset details (files, preview, cover) live in the full
                editor.
              </p>
              {licenseError && (
                <p className="mt-3 text-[13px] text-danger" role="alert">
                  {licenseError}
                </p>
              )}
              <div className="mt-4 space-y-4">
                {(["free", "pro"] as const).map((tier) => {
                  const product = productFor(tier);
                  const editing = licenseTier === tier && product;
                  return (
                    <div
                      key={tier}
                      className="border-t border-hairline pt-3 first:border-t-0 first:pt-0"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="label-caps">{tier}</span>
                        {!product && (
                          <button
                            type="button"
                            className="btn btn-ghost"
                            disabled={licenseCreating === tier}
                            data-busy={licenseCreating === tier || undefined}
                            onClick={() => void createLicense(tier)}
                          >
                            {licenseCreating === tier ? "Creating…" : `Add ${tier} license`}
                          </button>
                        )}
                      </div>
                      {product && !editing && (
                        <div className="mt-2 space-y-2">
                          <div className="flex flex-wrap items-center gap-2 text-[13.5px] text-ink">
                            <span className="min-w-0 truncate">{product.title}</span>
                            {!product.published && <span className="chip">draft</span>}
                            <span className="tnum text-dim">{product.price} EGP</span>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="button"
                              className="btn btn-ghost"
                              onClick={() => openLicense(tier)}
                            >
                              Edit
                            </button>
                            <Link
                              to={`/admin/products/${product.id}`}
                              className="btn btn-ghost"
                            >
                              Full editor
                            </Link>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              disabled={licenseDeleting === product.id}
                              data-busy={licenseDeleting === product.id || undefined}
                              onClick={() => void deleteLicense(product)}
                            >
                              {licenseDeleting === product.id ? "Deleting…" : "Delete"}
                            </button>
                          </div>
                        </div>
                      )}
                      {product && editing && (
                        <form
                          className="mt-3 space-y-3"
                          onSubmit={(e) => {
                            e.preventDefault();
                            void saveLicense();
                          }}
                        >
                          <div>
                            <label className="label-caps" htmlFor={`lic-title-${tier}`}>
                              Title
                            </label>
                            <input
                              id={`lic-title-${tier}`}
                              className="field mt-2"
                              value={licenseTitle}
                              onChange={(e) => setLicenseTitle(e.target.value)}
                              required
                              maxLength={200}
                            />
                          </div>
                          <div className="grid gap-3 sm:grid-cols-2">
                            <div>
                              <label className="label-caps" htmlFor={`lic-price-${tier}`}>
                                Price (EGP)
                              </label>
                              <input
                                id={`lic-price-${tier}`}
                                className="field mt-2 tnum"
                                type="number"
                                min={0}
                                max={1e6}
                                value={licensePrice}
                                onChange={(e) => setLicensePrice(e.target.value)}
                                required
                              />
                            </div>
                            <div>
                              <span className="label-caps">Status</span>
                              <div className="mt-2 flex flex-wrap gap-2">
                                <button
                                  type="button"
                                  className="chip"
                                  data-on={licensePublished}
                                  aria-pressed={licensePublished}
                                  onClick={() => setLicensePublished(true)}
                                >
                                  Published
                                </button>
                                <button
                                  type="button"
                                  className="chip"
                                  data-on={!licensePublished}
                                  aria-pressed={!licensePublished}
                                  onClick={() => setLicensePublished(false)}
                                >
                                  Draft
                                </button>
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-wrap gap-2">
                            <button
                              type="submit"
                              className="btn btn-primary"
                              disabled={licenseSaving || !licenseTitle.trim() || !licensePriceOk}
                              data-busy={licenseSaving || undefined}
                            >
                              {licenseSaving ? "Saving…" : "Save license"}
                            </button>
                            <button
                              type="button"
                              className="btn btn-ghost"
                              disabled={licenseSaving}
                              onClick={closeLicense}
                            >
                              Cancel
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="panel rounded-2xl p-6">
              <h2 className={H2}>Cover</h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                Shown on the Apps list and the app page. Square images work best.
              </p>
              <div className="mt-4">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={`Cover art for ${app.name}`}
                    className="aspect-square w-full rounded-xl border border-hairline object-cover"
                  />
                ) : (
                  <div
                    className="flex aspect-square w-full items-center justify-center rounded-xl border border-hairline"
                    aria-hidden
                  >
                    <svg width="24" height="24" viewBox="0 0 20 20" fill="none" className="text-dim">
                      <rect x="3" y="4" width="14" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
                      <circle cx="7.5" cy="8.5" r="1.4" stroke="currentColor" strokeWidth="1.2" />
                      <path d="m4.5 14 4-4 2.5 2.5 2-2 2.5 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </div>
                )}
                <input
                  ref={coverInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  hidden
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) uploadCover(f);
                    e.target.value = "";
                  }}
                />
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    className={`btn ${coverKey ? "btn-ghost" : "btn-primary"}`}
                    disabled={uploading}
                    data-busy={uploading || undefined}
                    onClick={() => coverInput.current?.click()}
                  >
                    {uploading ? "Uploading…" : coverKey ? "Replace cover" : "Upload cover"}
                  </button>
                  <span className="label-caps text-dim">png · jpg · webp</span>
                </div>
              </div>
              {coverError && (
                <p className="mt-4 text-[13px] text-danger" role="alert">
                  {coverError}
                </p>
              )}
            </section>

            <section className="panel rounded-2xl p-6">
              <h2 className={H2}>Tags</h2>
              <p className="mt-1 text-[13px] leading-snug text-dim">
                Filter chips on the Apps page only — never in Assets. Rename or delete tags in{" "}
                <Link
                  to="/admin/tags"
                  className="text-ink underline underline-offset-4 hover:text-accent-text"
                >
                  Tags
                </Link>
                .
              </p>
              <div className="mt-4 flex flex-wrap gap-2" aria-busy={savingTags || undefined}>
                {tags.map((t) => {
                  const on = tagIds.includes(t.id);
                  return (
                    <label key={t.id} className="chip cursor-pointer" data-on={on}>
                      <input
                        type="checkbox"
                        checked={on}
                        disabled={savingTags || addingTag}
                        className="sr-only"
                        onChange={(e) => toggleTag(t.id, e.target.checked)}
                      />
                      {t.name}
                    </label>
                  );
                })}
                {tags.length === 0 && (
                  <span className="label-caps text-dim">no tags yet — create one below</span>
                )}
              </div>
              {tagError && (
                <p className="mt-3 text-[13px] text-danger" role="alert">
                  {tagError}
                </p>
              )}
              <div className="mt-4 flex gap-2">
                <label className="sr-only" htmlFor="app-newtag">
                  New tag name
                </label>
                <input
                  id="app-newtag"
                  className="field min-w-0 flex-1"
                  value={newTag}
                  onChange={(e) => setNewTag(e.target.value)}
                  placeholder="Create tag"
                />
                <button
                  type="button"
                  className="btn btn-ghost shrink-0"
                  disabled={addingTag || !newTag.trim()}
                  data-busy={addingTag || undefined}
                  onClick={() => addTag()}
                >
                  Add
                </button>
              </div>
            </section>
          </aside>
        )}
      </div>
    </>
  );
}
