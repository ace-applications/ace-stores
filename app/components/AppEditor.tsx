import { useEffect, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useRevalidator } from "react-router";
import {
  adminCreateApp,
  adminCreateProduct,
  adminCreateTag,
  adminDeleteProduct,
  adminPresign,
  adminSetAppTags,
  adminTags,
  adminUpdateApp,
  adminUpdateProduct,
  type AdminApp,
  type AdminAppBody,
  type AdminAppProduct,
  type AdminTag,
} from "../lib/admin-api";
import { errorStatus, friendlyError } from "../lib/errors";
import { featureKey, featureLabel } from "../lib/features";
import { useConfirm, useToast } from "./admin-ux";
import { uploadToBucket } from "./ProductEditor";

const lines = (text: string) =>
  text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

/** Default callback for ACE desktop apps (see @ace/authorizer-sdk). */
const DEFAULT_REDIRECT = "ace-auth://callback";
const MAX_FEATURES = 50;
const MAX_FEATURE_LEN = 100;
const MAX_REDIRECTS = 20;
const MAX_REDIRECT_LEN = 500;
const MAX_COVER_BYTES = 5 * 1024 * 1024;
const ALLOWED_COVER_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const BLOCKED_REDIRECT_PROTOCOLS = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:"]);

function featureError(rows: string[]): string | null {
  if (rows.length > MAX_FEATURES) return `Keep to ${MAX_FEATURES} features or fewer (${rows.length} now).`;
  const tooLong = rows.find((r) => r.length > MAX_FEATURE_LEN);
  if (tooLong) return `Each line must be ${MAX_FEATURE_LEN} characters or fewer (${tooLong.length} now).`;
  return null;
}

function redirectError(rows: string[]): string | null {
  if (rows.length > MAX_REDIRECTS) return `Keep to ${MAX_REDIRECTS} redirects or fewer (${rows.length} now).`;
  for (const row of rows) {
    if (row.length > MAX_REDIRECT_LEN) return `Each redirect must be ${MAX_REDIRECT_LEN} characters or fewer (${row.length} now).`;
    try {
      const url = new URL(row);
      if (BLOCKED_REDIRECT_PROTOCOLS.has(url.protocol)) return `Unsupported redirect scheme: ${url.protocol}`;
      if (url.protocol !== "http:" && url.protocol !== "https:" && !row.includes(":/")) {
        return `Invalid redirect URL: ${row}`;
      }
    } catch {
      return `Invalid redirect URL: ${row}`;
    }
  }
  return null;
}

interface AppBaseline {
  name: string;
  description: string;
  freeFeatures: string;
  proFeatures: string;
  redirects: string;
  graceHours: string;
  status: "active" | "inactive";
}

function baselineFromApp(app: AdminApp | null): AppBaseline {
  return {
    name: app?.name ?? "",
    description: app?.description ?? "",
    freeFeatures: (app?.freeFeatures ?? []).join("\n"),
    proFeatures: (app?.proFeatures ?? []).join("\n"),
    redirects: (app?.allowedRedirects ?? [DEFAULT_REDIRECT]).join("\n"),
    graceHours: String(app?.offlineGraceHours ?? 24),
    status: app?.status ?? "active",
  };
}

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
  const problem = featureError(rows);
  const shown = rows.slice(0, 6).map(featureLabel);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <label className="label-caps" htmlFor={id}>
          {label}
          {rows.length > 0 && (
            <span className="ms-2 font-normal text-dim tnum">
              {rows.length}/{MAX_FEATURES}
            </span>
          )}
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
      {problem && (
        <p className="mt-1.5 text-[12.5px] text-danger" role="alert">
          {problem}
        </p>
      )}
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
  const { ask, dialog } = useConfirm();
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [coverProgress, setCoverProgress] = useState<number | null>(null);
  const [removingCover, setRemovingCover] = useState(false);
  const [savingTags, setSavingTags] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [tagError, setTagError] = useState<string | null>(null);

  const [baseline, setBaseline] = useState<AppBaseline>(() => baselineFromApp(app));
  const [appId, setAppId] = useState(app?.appId ?? "");
  const [name, setName] = useState(baseline.name);
  const [description, setDescription] = useState(baseline.description);
  const [freeFeatures, setFreeFeatures] = useState(baseline.freeFeatures);
  const [proFeatures, setProFeatures] = useState(baseline.proFeatures);
  const [redirects, setRedirects] = useState(baseline.redirects);
  const [graceHours, setGraceHours] = useState(baseline.graceHours);
  const [status, setStatus] = useState<"active" | "inactive">(baseline.status);

  const [localTags, setLocalTags] = useState<AdminTag[]>(tags);
  const [tagIds, setTagIds] = useState<number[]>(() => app?.tags.map((t) => t.id) ?? []);
  const [newTag, setNewTag] = useState("");

  // license product editor (free/pro) managed on this page
  const [licenseTier, setLicenseTier] = useState<"free" | "pro" | null>(null);
  const [licenseBase, setLicenseBase] = useState({ title: "", price: "", published: false });
  const [licenseTitle, setLicenseTitle] = useState("");
  const [licensePrice, setLicensePrice] = useState("");
  const [licensePublished, setLicensePublished] = useState(false);
  const [licenseSaving, setLicenseSaving] = useState(false);
  const [licenseCreating, setLicenseCreating] = useState<"free" | "pro" | null>(null);
  const [licenseDeleting, setLicenseDeleting] = useState<number | null>(null);
  const [licenseError, setLicenseError] = useState<string | null>(null);

  const coverInput = useRef<HTMLInputElement>(null);
  const promptedBlock = useRef(false);
  const coverKey = app?.thumbnailKey ?? null;
  const coverUrl = app?.thumbnailUrl ?? null;

  useEffect(() => {
    setLocalTags((prev) => {
      const merged = new Map(tags.map((t) => [t.id, t]));
      for (const t of prev) if (!merged.has(t.id)) merged.set(t.id, t);
      return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name));
    });
  }, [tags]);

  useEffect(() => {
    const next = baselineFromApp(app);
    setBaseline(next);
    setAppId(app?.appId ?? "");
    setName(next.name);
    setDescription(next.description);
    setFreeFeatures(next.freeFeatures);
    setProFeatures(next.proFeatures);
    setRedirects(next.redirects);
    setGraceHours(next.graceHours);
    setStatus(next.status);
    setLicenseTier(null);
    setLicenseError(null);
    setError(null);
    setCoverError(null);
    setTagError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when switching rows
  }, [app?.id]);

  const tagSig = app ? app.tags.map((t) => t.id).sort((a, b) => a - b).join(",") : "";
  useEffect(() => {
    if (savingTags) return;
    setTagIds(tagSig ? tagSig.split(",").map(Number) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by id + tag signature
  }, [app?.id, tagSig]);

  const freeRows = lines(freeFeatures);
  const proRows = lines(proFeatures);
  const redirectRows = lines(redirects);
  const freeErr = featureError(freeRows);
  const proErr = featureError(proRows);
  const redirectsErr = redirectError(redirectRows);

  const grace = Number(graceHours);
  const graceOk = Number.isInteger(grace) && grace >= 1 && grace <= 720;
  const idOk = creating ? /^[a-z0-9.-]{3,100}$/.test(appId.trim()) : true;
  const idInvalid = creating && appId.trim() !== "" && !idOk;
  const saveable =
    name.trim() !== "" && idOk && graceOk && !freeErr && !proErr && !redirectsErr;

  const dirty =
    !creating &&
    app !== null &&
    (name !== baseline.name ||
      description !== baseline.description ||
      freeFeatures !== baseline.freeFeatures ||
      proFeatures !== baseline.proFeatures ||
      redirects !== baseline.redirects ||
      graceHours !== baseline.graceHours ||
      status !== baseline.status);

  const licenseDirty =
    licenseTier !== null &&
    (licenseTitle !== licenseBase.title ||
      licensePrice !== licenseBase.price ||
      licensePublished !== licenseBase.published);

  const anyDirty = dirty || licenseDirty;
  const blocker = useBlocker(anyDirty);
  useEffect(() => {
    if (blocker.state !== "blocked") {
      promptedBlock.current = false;
      return;
    }
    if (promptedBlock.current) return;
    promptedBlock.current = true;
    ask({
      title: "Leave with unsaved changes?",
      body: "Changes you haven't saved on this app will be lost.",
      confirmLabel: "Leave anyway",
      danger: true,
      action: () => blocker.proceed(),
      onCancel: () => blocker.reset(),
    });
  }, [blocker, ask]);
  useEffect(() => {
    if (!anyDirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [anyDirty]);

  const proKeys = new Set(proRows.map(featureKey));
  const proMissing = freeRows.filter((row) => !proKeys.has(featureKey(row)));

  function addFreeToPro() {
    if (proMissing.length === 0) return;
    setProFeatures([...proRows, ...proMissing].join("\n"));
  }

  const productFor = (tier: "free" | "pro"): AdminAppProduct | undefined =>
    app?.products.find((p) => p.grantsTier === tier);

  const trimmedLicensePrice = licensePrice.trim();
  const isIntPrice = /^\d+$/.test(trimmedLicensePrice);
  const parsedLicensePrice = isIntPrice ? Number(trimmedLicensePrice) : NaN;
  const licensePriceError =
    licenseTier === "free"
      ? null
      : !isIntPrice
        ? "Use a whole number in EGP (no decimals)."
        : parsedLicensePrice > 1e6
          ? "Price must be 1,000,000 EGP or less."
          : licenseTier === "pro" && licensePublished && parsedLicensePrice <= 0
            ? "Published Pro tier price must be greater than 0 EGP."
            : null;
  const licensePriceOk = licenseTier === "free" || licensePriceError === null;

  function loadLicense(tier: "free" | "pro") {
    const p = productFor(tier);
    const next = {
      title: p?.title ?? (app ? `${app.name} ${tier === "pro" ? "Pro" : "Free"}` : ""),
      price: tier === "free" ? "0" : String(p?.price ?? 0),
      published: p?.published ?? tier === "free",
    };
    setLicenseTier(tier);
    setLicenseError(null);
    setLicenseBase(next);
    setLicenseTitle(next.title);
    setLicensePrice(next.price);
    setLicensePublished(next.published);
  }

  function openLicense(tier: "free" | "pro") {
    if (licenseDirty && licenseTier !== tier) {
      ask({
        title: "Discard unsaved license edits?",
        body: "Switching tiers drops changes you haven't saved.",
        confirmLabel: "Discard",
        danger: true,
        action: () => loadLicense(tier),
      });
      return;
    }
    loadLicense(tier);
  }

  function closeLicense() {
    if (licenseSaving) return;
    const clear = () => {
      setLicenseTier(null);
      setLicenseError(null);
    };
    if (licenseDirty) {
      ask({
        title: "Discard unsaved license edits?",
        body: "Closing now drops changes you haven't saved.",
        confirmLabel: "Discard",
        danger: true,
        action: clear,
      });
      return;
    }
    clear();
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
      show(
        tier === "pro"
          ? "Pro draft created — set a price before publishing"
          : "Free license created",
      );
      revalidator.revalidate();
    } catch (err) {
      setLicenseError(friendlyError(err, "Couldn't create the license product."));
    } finally {
      setLicenseCreating(null);
    }
  }

  async function saveLicense() {
    if (!app || !licenseTier || !licensePriceOk) return;
    const p = productFor(licenseTier);
    if (!p) return;
    setLicenseError(null);
    setLicenseSaving(true);
    try {
      await adminUpdateProduct(p.id, {
        title: licenseTitle.trim(),
        price: licenseTier === "free" ? 0 : parsedLicensePrice,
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

  function deleteLicense(p: AdminAppProduct) {
    ask({
      title: `Delete "${p.title}"?`,
      body: "Orders that already bought it will block the delete. Existing licenses stay active and are not revoked.",
      confirmLabel: "Delete license",
      danger: true,
      action: () => {
        setLicenseError(null);
        setLicenseDeleting(p.id);
        void (async () => {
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
        })();
      },
    });
  }

  async function commitSave() {
    const normalized: AppBaseline = {
      name: name.trim(),
      description: description.trim(),
      freeFeatures: freeRows.join("\n"),
      proFeatures: proRows.join("\n"),
      redirects: redirectRows.join("\n"),
      graceHours: String(grace),
      status,
    };
    const body: AdminAppBody = {
      name: normalized.name,
      description: normalized.description || null,
      freeFeatures: freeRows,
      proFeatures: proRows,
      allowedRedirects: redirectRows,
      status: normalized.status,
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
      setName(normalized.name);
      setDescription(normalized.description);
      setFreeFeatures(normalized.freeFeatures);
      setProFeatures(normalized.proFeatures);
      setRedirects(normalized.redirects);
      setGraceHours(normalized.graceHours);
      setStatus(normalized.status);
      setBaseline(normalized);
      show("Saved");
      revalidator.revalidate();
    } catch (err) {
      setError(friendlyError(err, "That didn't save. Try again."));
    } finally {
      setSaving(false);
    }
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!saveable) return;
    setError(null);
    if (!creating && app?.status === "active" && status === "inactive") {
      ask({
        title: `Deactivate ${app.name}?`,
        body: "It will be hidden from Apps, and sign-in, license verification, and device activation will stop for all buyers.",
        confirmLabel: "Deactivate app",
        danger: true,
        action: () => void commitSave(),
      });
      return;
    }
    void commitSave();
  }

  function uploadCover(f: File) {
    setCoverError(null);
    if (!ALLOWED_COVER_TYPES.has(f.type)) {
      setCoverError("Use a PNG, JPEG, or WebP image.");
      return;
    }
    if (f.size > MAX_COVER_BYTES) {
      setCoverError("Cover image must be 5 MB or smaller.");
      return;
    }
    setUploading(true);
    setCoverProgress(0);
    void (async () => {
      try {
        const pres = await adminPresign({
          kind: "thumbnail",
          fileName: f.name,
          contentType: f.type,
        });
        await uploadToBucket(pres.uploadUrl, f, pres.contentType, setCoverProgress);
        await adminUpdateApp(app!.id, { thumbnailKey: pres.key });
        show("Cover updated");
        revalidator.revalidate();
      } catch (err) {
        setCoverError(friendlyError(err, "Cover upload failed. Nothing changed — try again."));
      } finally {
        setUploading(false);
        setCoverProgress(null);
      }
    })();
  }

  function removeCover() {
    if (!app || !coverKey || removingCover) return;
    setCoverError(null);
    setRemovingCover(true);
    void (async () => {
      try {
        await adminUpdateApp(app.id, { thumbnailKey: null });
        show("Cover removed");
        revalidator.revalidate();
      } catch (err) {
        setCoverError(friendlyError(err, "Couldn't remove the cover. Try again."));
      } finally {
        setRemovingCover(false);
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
      const prev = tagIds;
      let createdTag: AdminTag | null = null;
      try {
        let tag: AdminTag | undefined;
        try {
          tag = await adminCreateTag({ name: n });
          createdTag = tag;
          setLocalTags((list) =>
            list.some((t) => t.id === tag!.id)
              ? list
              : [...list, tag!].sort((a, b) => a.name.localeCompare(b.name)),
          );
        } catch (err) {
          if (errorStatus(err) !== 409) throw err;
          // Already exists: resolve it so retries attach instead of dead-ending
          const fresh = await adminTags().catch(() => localTags);
          setLocalTags(fresh);
          tag = fresh.find((t) => t.name.toLowerCase() === n.toLowerCase());
          if (!tag) throw err;
        }
        const next = prev.includes(tag.id) ? prev : [...prev, tag.id];
        setTagIds(next);
        await adminSetAppTags(app!.id, next);
        setNewTag("");
        show(`Tagged "${tag.name}"`);
        revalidator.revalidate();
      } catch (err) {
        if (createdTag) {
          setTagIds(prev);
          setNewTag("");
          setTagError("Tag created, but attaching failed — click it above to retry.");
          revalidator.revalidate();
        } else {
          setTagError(friendlyError(err, "That tag didn't save. Try again."));
        }
      } finally {
        setAddingTag(false);
      }
    })();
  }

  return (
    <>
      {toast}
      {dialog}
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
                <span className={`${HINT} max-w-[34ch]`}>
                  {status === "active"
                    ? "Shown in Apps. Buyers can sign in, activate devices, and verify licenses."
                    : "Hidden from Apps. Sign-in, verification, and device activation stop for all buyers."}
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
                  {redirectRows.length > 0 && (
                    <span className="ms-2 font-normal text-dim tnum">
                      {redirectRows.length}/{MAX_REDIRECTS}
                    </span>
                  )}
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
                  callbacks on http://127.0.0.1:&lt;port&gt; always work.
                </span>
                {redirectsErr && (
                  <p className="mt-1.5 text-[12.5px] text-danger" role="alert">
                    {redirectsErr}
                  </p>
                )}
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
                                step={1}
                                min={tier === "pro" && licensePublished ? 1 : 0}
                                max={1e6}
                                value={tier === "free" ? "0" : licensePrice}
                                readOnly={tier === "free"}
                                disabled={tier === "free"}
                                onChange={(e) => setLicensePrice(e.target.value)}
                                required
                              />
                              {tier === "free" ? (
                                <span className={HINT}>Free tier price is always 0 EGP.</span>
                              ) : licensePriceError ? (
                                <p className="mt-1.5 text-[12.5px] text-danger" role="alert">
                                  {licensePriceError}
                                </p>
                              ) : null}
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
                    disabled={uploading || removingCover}
                    data-busy={uploading || undefined}
                    onClick={() => coverInput.current?.click()}
                  >
                    {uploading ? "Uploading…" : coverKey ? "Replace cover" : "Upload cover"}
                  </button>
                  {coverKey && (
                    <button
                      type="button"
                      className="btn btn-ghost"
                      disabled={uploading || removingCover}
                      data-busy={removingCover || undefined}
                      onClick={() => removeCover()}
                    >
                      {removingCover ? "Removing…" : "Remove cover"}
                    </button>
                  )}
                  <span className="label-caps text-dim">png · jpg · webp · max 5 MB</span>
                </div>
                {uploading && (
                  <div
                    className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-panel2"
                    role="progressbar"
                    aria-label="Uploading cover image"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={coverProgress ?? undefined}
                  >
                    <div
                      className={`h-full rounded-full bg-accent${coverProgress === null ? " animate-pulse" : " transition-[width] duration-150"}`}
                      style={{
                        width: coverProgress !== null ? `${Math.max(2, Math.min(100, coverProgress))}%` : "35%",
                      }}
                    />
                  </div>
                )}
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
                {localTags.map((t) => {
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
                {localTags.length === 0 && (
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
