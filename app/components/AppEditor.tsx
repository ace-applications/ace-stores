import { useEffect, useRef, useState } from "react";
import { Link, useBlocker, useNavigate, useRevalidator } from "react-router";
import {
  adminCreateApp,
  adminCreateTag,
  adminPresign,
  adminSetAppTags,
  adminUpdateApp,
  type AdminApp,
  type AdminAppBody,
  type AdminTag,
} from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { useToast } from "./admin-ux";
import { uploadToBucket } from "./ProductEditor";

const lines = (text: string) =>
  text
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);

const HINT = "mt-1 block text-[12.5px] leading-snug text-dim";

/** Editor for one desktop app — create mode (`app = null`) or edit mode.
 *  License products point at this app by `appId` (set in the asset editor). */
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
  const [redirects, setRedirects] = useState((app?.allowedRedirects ?? []).join("\n"));
  const [graceHours, setGraceHours] = useState(String(app?.offlineGraceHours ?? 24));
  const [status, setStatus] = useState<"active" | "inactive">(app?.status ?? "active");

  const [tagIds, setTagIds] = useState<number[]>(() => app?.tags.map((t) => t.id) ?? []);
  const [newTag, setNewTag] = useState("");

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
    } else {
      setAppId("");
      setName("");
      setDescription("");
      setFreeFeatures("");
      setProFeatures("");
      setRedirects("");
      setGraceHours("24");
      setStatus("active");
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

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!saveable) return;
    setError(null);
    const body: AdminAppBody = {
      name: name.trim(),
      description: description.trim() || null,
      freeFeatures: lines(freeFeatures),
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
        <form onSubmit={(e) => void save(e)} className="panel rounded-2xl p-6">
          <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
            Details
          </h2>
          <div className="mt-5 space-y-4">
            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_12rem]">
              <div className="min-w-0">
                <label className="label-caps" htmlFor="app-name">Name</label>
                <input
                  id="app-name"
                  className="field mt-2"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  required
                  maxLength={200}
                />
              </div>
              <div className="min-w-0">
                <label className="label-caps" htmlFor="app-id">App id</label>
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
                <span className={HINT}>
                  {creating
                    ? "Lowercase letters, digits, dots, and dashes."
                    : "Fixed — products link to this app by its id."}
                </span>
              </div>
            </div>

            <div>
              <label className="label-caps" htmlFor="app-desc">Description</label>
              <textarea
                id="app-desc"
                className="field mt-2 h-28"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                maxLength={5000}
                placeholder="What the app does — Markdown allowed"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="label-caps" htmlFor="app-free">Free features</label>
                <textarea
                  id="app-free"
                  className="field mt-2 h-32"
                  value={freeFeatures}
                  onChange={(e) => setFreeFeatures(e.target.value)}
                  placeholder={"Peak normalising | peak_normalization\nbroadcast_presets"}
                />
                <span className={HINT}>
                  One per line. Use “Label | key” to show a readable label in the store; the app
                  checks the key.
                </span>
              </div>
              <div className="min-w-0">
                <label className="label-caps" htmlFor="app-pro">Pro features</label>
                <textarea
                  id="app-pro"
                  className="field mt-2 h-32"
                  value={proFeatures}
                  onChange={(e) => setProFeatures(e.target.value)}
                  placeholder={"Auto gain | auto_gain\npro.automation"}
                />
                <span className={HINT}>Include the free keys too.</span>
              </div>
            </div>

            <div>
              <label className="label-caps" htmlFor="app-redirects">Allowed redirects</label>
              <textarea
                id="app-redirects"
                className="field mt-2 h-24"
                value={redirects}
                onChange={(e) => setRedirects(e.target.value)}
                placeholder={"one per line\nace-auth://callback"}
              />
              <span className={HINT}>
                Where the browser sends the sign-in code. Exact match; 127.0.0.1 ports are always
                allowed.
              </span>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0">
                <label className="label-caps" htmlFor="app-grace">Offline grace (hours)</label>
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
                  How long a license keeps working offline before it must check in again. 1–720,
                  default 24.
                </span>
              </div>
              <div className="min-w-0">
                <span className="label-caps">Status</span>
                <div className="mt-2 flex flex-wrap gap-2" role="group" aria-label="App status">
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
              </div>
            </div>
          </div>

          {error && (
            <p className="mt-4 text-[13px] text-danger" role="alert">{error}</p>
          )}
          {!graceOk && (
            <p className="mt-4 text-[13px] text-danger" role="alert">
              Offline grace must be a whole number of hours, 1–720.
            </p>
          )}
          <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-hairline pt-4">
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
              <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
                License products
              </h2>
              <p className="mt-1 text-[13px] text-dim">
                Free and Pro products linked to this app. Link or change them in the asset editor.
              </p>
              <div className="mt-4 space-y-2">
                {(["free", "pro"] as const).map((tier) => {
                  const product = app.products.find((p) => p.grantsTier === tier);
                  return (
                    <div
                      key={tier}
                      className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-2 first:border-t-0 first:pt-0"
                    >
                      <span className="label-caps">{tier}</span>
                      {product ? (
                        <Link
                          to={`/admin/products/${product.id}`}
                          className="min-w-0 truncate text-[13.5px] text-ink underline-offset-4 hover:text-accent-text hover:underline"
                        >
                          {product.title}
                          {!product.published ? " (draft)" : ""}
                        </Link>
                      ) : (
                        <span className="text-[13px] text-dim">
                          Not linked yet — set it in Assets
                        </span>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="panel rounded-2xl p-6">
              <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
                Cover
              </h2>
              <p className="mt-1 text-[13px] text-dim">Art shown on the Apps list and the app page.</p>
              <div className="mt-4">
                {coverUrl ? (
                  <img
                    src={coverUrl}
                    alt={`Cover art for ${app.name}`}
                    className="aspect-square w-full rounded-xl border border-hairline object-cover"
                  />
                ) : (
                  <div className="flex aspect-square w-full items-center justify-center rounded-xl border border-hairline" aria-hidden>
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
                <p className="mt-4 text-[13px] text-danger" role="alert">{coverError}</p>
              )}
            </section>

            <section className="panel rounded-2xl p-6">
              <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
                Tags
              </h2>
              <p className="mt-1 text-[13px] text-dim">
                Filter chips on the Apps page only — never in Assets.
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
                <p className="mt-3 text-[13px] text-danger" role="alert">{tagError}</p>
              )}
              <div className="mt-4 flex gap-2">
                <label className="sr-only" htmlFor="app-newtag">New tag name</label>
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
