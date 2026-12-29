import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useRevalidator, useBlocker } from "react-router";
import {
  adminAddFile,
  adminCreateProduct,
  adminCreateTag,
  adminDeleteFile,
  adminDeleteProduct,
  adminPresign,
  adminSetProductTags,
  adminUpdateProduct,
  type AdminApp,
  type AdminTag,
} from "../lib/admin-api";
import type { ProductShape } from "../lib/api";
import { previewSrc } from "../lib/api";
import { friendlyError } from "../lib/errors";
import { useConfirm, useToast } from "./admin-ux";
import { Markdown } from "./Markdown";

type Section = "details" | "preview" | "cover" | "tags" | "files" | "danger";
type UploadKind = "thumbnail" | "preview" | "material";
type UploadState = { name: string; progress: number | null };

/** Editor for one product — create mode (`product = null`) or edit mode.
 *  The page dirties relative to the loader's snapshot, warns on navigation
 *  (useBlocker) and on unload, and publishes via an immediate toggle. Each
 *  control owns its own pending state: a tag change never greys the details
 *  form, and every discrete action changes the screen in the click frame. */
export function ProductEditor({
  product,
  tags,
  apps,
  creating,
}: {
  product: ProductShape | null;
  tags: AdminTag[];
  apps: AdminApp[];
  creating: boolean;
}) {
  const revalidator = useRevalidator();
  const navigate = useNavigate();
  const [savingDetails, setSavingDetails] = useState(false);
  const [creatingBusy, setCreatingBusy] = useState(false);
  const [publishing, setPublishing] = useState(false);
  // published toggle swipes immediately (same rule as orders: the chip is the
  // interaction, the round trip is not) — cleared once the loader agrees.
  const [pendingPublished, setPendingPublished] = useState<boolean | null>(null);
  const [uploads, setUploads] = useState<Partial<Record<UploadKind, UploadState>>>({});
  const [errors, setErrors] = useState<Partial<Record<Section, string>>>({});
  // previewUrl lives in the Preview section (upload/remove actions only);
  // the Details save never touches it, so a save cannot clobber an in-flight
  // preview change on a slow wire.
  const [title, setTitle] = useState(product?.title ?? "");
  const [price, setPrice] = useState(product ? String(product.price) : "");
  const [desc, setDesc] = useState(product?.description ?? "");
  const [descTab, setDescTab] = useState<"write" | "preview">("write");
  // license link: appId + grantsTier travel together (backend enforces it)
  const [appId, setAppId] = useState(product?.appId ?? "");
  const [appTier, setAppTier] = useState<"free" | "pro">(product?.grantsTier ?? "free");

  const [tagIds, setTagIds] = useState<number[]>(() => product?.tags.map((t) => t.id) ?? []);
  const [savingTags, setSavingTags] = useState(false);
  const [addingTag, setAddingTag] = useState(false);
  const [newTag, setNewTag] = useState("");
  const [removedFiles, setRemovedFiles] = useState<Record<number, true>>({});
  const [previewRemoved, setPreviewRemoved] = useState(false);
  const [deletingProduct, setDeletingProduct] = useState(false);

  const fileInput = useRef<HTMLInputElement>(null);
  const thumbInput = useRef<HTMLInputElement>(null);
  const previewInput = useRef<HTMLInputElement>(null);
  const { ask, dialog } = useConfirm();
  const { show, toast } = useToast();

  const setErr = (section: Section, message: string | null) =>
    setErrors((e) => {
      const next = { ...e };
      if (message) next[section] = message;
      else delete next[section];
      return next;
    });

  /* baseline of the loader data: dirty = form differs from this; reset when the
     loaded row changes id, and re-set explicitly after each successful save */
  const [baseline, setBaseline] = useState(() =>
    product
      ? {
          title: product.title,
          price: String(product.price),
          desc: product.description ?? "",
          appId: product.appId ?? "",
          tier: product.grantsTier ?? "free",
        }
      : { title: "", price: "", desc: "", appId: "", tier: "free" },
  );
  useEffect(() => {
    if (product) {
      setTitle(product.title);
      setPrice(String(product.price));
      setDesc(product.description ?? "");
      setAppId(product.appId ?? "");
      setAppTier(product.grantsTier ?? "free");
      setBaseline({
        title: product.title,
        price: String(product.price),
        desc: product.description ?? "",
        appId: product.appId ?? "",
        tier: product.grantsTier ?? "free",
      });
    } else {
      setTitle("");
      setPrice("");
      setDesc("");
      setAppId("");
      setAppTier("free");
      setBaseline({ title: "", price: "", desc: "", appId: "", tier: "free" });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset only when switching rows; mid-edit revalidates must not clobber typing
  }, [product?.id]);

  // the loader is the truth for tags unless a tag write is still in flight
  const tagSig = product ? product.tags.map((t) => t.id).sort((a, b) => a - b).join(",") : "";
  useEffect(() => {
    if (savingTags) return;
    setTagIds(tagSig ? tagSig.split(",").map(Number) : []);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by id + tag signature, not the array identity
  }, [product?.id, tagSig]);

  // drop the publish overlay once the loader's value matches the swipe
  useEffect(() => {
    if (pendingPublished !== null && (product?.published ?? false) === pendingPublished) {
      setPendingPublished(null);
    }
  }, [product?.published, pendingPublished]);

  const dirty =
    !creating &&
    (title !== baseline.title ||
      Math.trunc(Number(price) || 0) !== Number(baseline.price) ||
      desc !== baseline.desc ||
      appId !== baseline.appId ||
      (appId !== "" && appTier !== baseline.tier));

  const blocker = useBlocker(dirty);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (confirm("Unsaved changes — leave this asset anyway?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [dirty]);

  const published = product?.published ?? false;
  const displayedPublished = pendingPublished ?? published;
  const displayFiles = product ? product.files.filter((f) => !removedFiles[f.id]) : [];
  const showPreview = Boolean(product?.previewUrl) && !previewRemoved;

  const setUpload = (kind: UploadKind, state: UploadState | null) =>
    setUploads((u) => {
      const next = { ...u };
      if (state) next[kind] = state;
      else delete next[kind];
      return next;
    });

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setErr("details", null);
    const body = {
      title: title.trim(),
      price: effectiveFree ? 0 : Math.trunc(Number(price) || 0),
      description: isLicense ? product!.description : desc || null,
      appId: appId || null,
      grantsTier: appId ? appTier : null,
    };
    if (creating) {
      setCreatingBusy(true);
      try {
        const created = await adminCreateProduct({ ...body, published: false });
        navigate(`/admin/products/${created.id}`);
      } catch (err) {
        setErr("details", friendlyError(err, "Couldn't create the asset."));
        setCreatingBusy(false);
      }
      return;
    }
    setSavingDetails(true);
    try {
      await adminUpdateProduct(product!.id, body);
      setBaseline({
        title: body.title,
        price: String(body.price),
        desc: body.description ?? "",
        appId: appId,
        tier: appTier,
      });
      show("Saved");
      revalidator.revalidate();
    } catch (err) {
      setErr("details", friendlyError(err, "That didn't save. Try again."));
    } finally {
      setSavingDetails(false);
    }
  }

  const togglePublished = () => {
    if (publishing) return;
    const next = !published;
    setErr("details", null);
    setPendingPublished(next); // chip swipes before the round trip; loader truth reconciles
    setPublishing(true);
    void (async () => {
      try {
        await adminUpdateProduct(product!.id, { published: next });
        show(next ? "Published" : "Moved to drafts");
        revalidator.revalidate();
      } catch (err) {
        setPendingPublished(null);
        setErr("details", friendlyError(err, "That didn't save. Try again."));
      } finally {
        setPublishing(false);
      }
    })();
  };

  async function runUpload(kind: UploadKind, file: File, section: Section, fallback: string, done: () => Promise<void>) {
    setErr(section, null);
    setUpload(kind, { name: file.name, progress: 0 });
    try {
      await done();
    } catch (err) {
      setErr(section, friendlyError(err, fallback));
    } finally {
      setUpload(kind, null);
    }
  }

  function uploadThumb(f: File) {
    void runUpload("thumbnail", f, "cover", "Cover upload failed. Nothing changed — try again.", async () => {
      const pres = await adminPresign({ kind: "thumbnail", productId: product!.id, fileName: f.name, contentType: f.type || "image/png" });
      await uploadToBucket(pres.uploadUrl, f, pres.contentType, (progress) =>
        setUpload("thumbnail", { name: f.name, progress }),
      );
      await adminUpdateProduct(product!.id, { thumbnailKey: pres.key });
      show("Thumbnail updated");
      revalidator.revalidate();
    });
  }

  function uploadPreview(f: File) {
    void runUpload("preview", f, "preview", "Preview upload failed. Nothing changed — try again.", async () => {
      const pres = await adminPresign({ kind: "preview", productId: product!.id, fileName: f.name, contentType: f.type || "video/mp4" });
      await uploadToBucket(pres.uploadUrl, f, pres.contentType, (progress) =>
        setUpload("preview", { name: f.name, progress }),
      );
      // store the previews/<key> path, not the presigned URL — the key is
      // stable and buyers play it through /media/preview
      await adminUpdateProduct(product!.id, { previewUrl: pres.key });
      setPreviewRemoved(false);
      show("Preview updated");
      revalidator.revalidate();
    });
  }

  const removePreview = () =>
    ask({
      title: "Remove the preview video?",
      body: "Buying decisions keep working — the pack page falls back to its file manifest.",
      confirmLabel: "Remove",
      danger: true,
      action: () => {
        setErr("preview", null);
        setPreviewRemoved(true);
        void (async () => {
          try {
            await adminUpdateProduct(product!.id, { previewUrl: null });
            show("Preview removed");
            revalidator.revalidate();
          } catch (err) {
            setPreviewRemoved(false);
            setErr("preview", friendlyError(err, "That preview didn't come off. Try again."));
          }
        })();
      },
    });

  function uploadMaterial(f: File) {
    void runUpload("material", f, "files", "Upload failed. The file was not added — try again.", async () => {
      const pres = await adminPresign({ kind: "material", productId: product!.id, fileName: f.name, contentType: f.type || "application/octet-stream" });
      await uploadToBucket(pres.uploadUrl, f, pres.contentType, (progress) =>
        setUpload("material", { name: f.name, progress }),
      );
      await adminAddFile(product!.id, { name: f.name, storageKey: pres.key, sizeBytes: f.size });
      show("File added");
      revalidator.revalidate();
    });
  }

  const deleteFile = (fileId: number) =>
    ask({
      title: "Remove this file?",
      body: "Buyers with an active order lose access to it.",
      confirmLabel: "Remove",
      danger: true,
      action: () => {
        setErr("files", null);
        setRemovedFiles((r) => ({ ...r, [fileId]: true }));
        void (async () => {
          try {
            await adminDeleteFile(fileId);
            show("File removed");
            revalidator.revalidate();
          } catch (err) {
            setRemovedFiles((r) => {
              const next = { ...r };
              delete next[fileId];
              return next;
            });
            setErr("files", friendlyError(err, "That file didn't come off. Try again."));
          }
        })();
      },
    });

  function addTag() {
    const n = newTag.trim();
    if (!n || addingTag) return;
    setErr("tags", null);
    setAddingTag(true);
    void (async () => {
      try {
        const tag = await adminCreateTag({ name: n });
        const next = [...tagIds, tag.id];
        setTagIds(next);
        await adminSetProductTags(product!.id, next);
        setNewTag("");
        show(`Tagged "${n}"`);
        revalidator.revalidate();
      } catch (err) {
        setErr("tags", friendlyError(err, "That tag didn't save. Try again."));
      } finally {
        setAddingTag(false);
      }
    })();
  }

  function toggleTag(tid: number, checked: boolean) {
    if (savingTags || addingTag) return;
    const prev = tagIds;
    const next = checked ? [...tagIds, tid] : tagIds.filter((x) => x !== tid);
    setTagIds(next); // the chip flips in the click frame
    setErr("tags", null);
    setSavingTags(true);
    void (async () => {
      try {
        await adminSetProductTags(product!.id, next);
        revalidator.revalidate();
      } catch (err) {
        setTagIds(prev);
        setErr("tags", friendlyError(err, "That tag didn't save. Try again."));
      } finally {
        setSavingTags(false);
      }
    })();
  }

  const linkedApp = apps.find((a) => a.appId === appId);
  const isLicense = !creating && Boolean(product?.appId);

  const deleteProduct = () =>
    ask({
      title: isLicense ? "Delete this tier?" : "Delete this asset?",
      body: isLicense
        ? "Files detach. Orders block the delete; existing licenses stay active."
        : "Files and tags detach. Items with order history cannot be deleted.",
      confirmLabel: isLicense ? "Delete tier" : "Delete asset",
      danger: true,
      action: () => {
        setErr("danger", null);
        setDeletingProduct(true);
        void (async () => {
          try {
            await adminDeleteProduct(product!.id);
            navigate(isLicense && linkedApp ? `/admin/apps/${linkedApp.id}` : "/admin/products");
          } catch (err) {
            setErr("danger", friendlyError(err, "Couldn't delete the product."));
            setDeletingProduct(false);
          }
        })();
      },
    });

  const effectiveFree = appId !== "" && appTier === "free";
  const saveable =
    title.trim() !== "" &&
    (effectiveFree || (price !== "" && Number(price) >= 0 && Number(price) <= 1e6));
  const thumbUpload = uploads.thumbnail;
  const previewUpload = uploads.preview;
  const materialUpload = uploads.material;
  const busyUpload = Boolean(thumbUpload || previewUpload || materialUpload);

  return (
    <>
      {toast}
      {dialog}

      <div className={creating ? "max-w-2xl" : ""}>
        {!creating && (
          <section className="panel flex flex-wrap items-center justify-between gap-4 rounded-2xl px-5 py-4" aria-label="Storefront status">
            <div className="min-w-0">
              <h2 className="label-caps">{isLicense ? "App page" : "Storefront"}</h2>
              <p className="mt-1 text-[13.5px] text-dim">
                {isLicense
                  ? displayedPublished
                    ? "Live — buyers can see and get this tier on the app page."
                    : "Draft — hidden from the app page. Only the desk sees it."
                  : displayedPublished
                    ? "Live — buyers can see and buy this pack."
                    : "Draft — hidden from the storefront. Only the desk sees it."}
              </p>
            </div>
            <button
              type="button"
              className="chip shrink-0"
              data-on={displayedPublished}
              aria-pressed={displayedPublished}
              disabled={publishing}
              onClick={() => void togglePublished()}
              aria-busy={publishing || undefined}
            >
              {publishing
                ? displayedPublished
                  ? "Unpublishing…"
                  : "Publishing…"
                : displayedPublished
                  ? isLicense
                    ? "Live on app page"
                    : "Live on storefront"
                  : "Draft — hidden"}
            </button>
          </section>
        )}

        <div className={creating ? "" : "mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]"}>
          <div className="min-w-0 space-y-6">
            <form onSubmit={save} className="panel rounded-2xl p-6">
              <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Details</h2>
              {creating && (
                <p className="mt-1 text-[13px] text-dim">
                  Start with the name, price and description. Media, tags, files and publishing come next.
                </p>
              )}
              <div className="mt-5 space-y-4">
                <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_14rem]">
                  <div className="min-w-0">
                    <label className="label-caps" htmlFor="ed-title">Title</label>
                    <input id="ed-title" className="field mt-2" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} />
                  </div>
                  <div className="min-w-0">
                    <label className="label-caps" htmlFor="ed-price">Price (EGP)</label>
                    <input
                      id="ed-price"
                      className="field mt-2 tnum"
                      type="number"
                      step={1}
                      value={effectiveFree ? "0" : price}
                      readOnly={effectiveFree}
                      disabled={effectiveFree}
                      onChange={(e) => setPrice(e.target.value)}
                      required
                      min={0}
                      max={1e6}
                    />
                    <span className="label-caps mt-1 block">
                      {effectiveFree ? "free tier is always 0 EGP" : "whole EGP, no decimals"}
                    </span>
                  </div>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="min-w-0">
                    <label className="label-caps" htmlFor="ed-app">App (license product)</label>
                    <select
                      id="ed-app"
                      className="field mt-2 w-full"
                      value={appId}
                      onChange={(e) => setAppId(e.target.value)}
                    >
                      <option value="">None — an asset</option>
                      {apps.map((a) => (
                        <option key={a.id} value={a.appId}>
                          {a.name} ({a.appId})
                        </option>
                      ))}
                    </select>
                    <span className="label-caps mt-1 block">
                      {appId
                        ? "hidden from Assets; shown on the app page"
                        : "leave empty for an asset pack"}
                    </span>
                  </div>
                  <div className="min-w-0">
                    <label className="label-caps" htmlFor="ed-tier">Tier</label>
                    <select
                      id="ed-tier"
                      className="field mt-2 w-full"
                      value={appTier}
                      disabled={!appId}
                      onChange={(e) => setAppTier(e.target.value === "pro" ? "pro" : "free")}
                    >
                      <option value="free">Free</option>
                      <option value="pro">Pro</option>
                    </select>
                    <span className="label-caps mt-1 block">one product per app and tier</span>
                  </div>
                </div>
                {!isLicense && (
                  <div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label className="label-caps" htmlFor="ed-desc">Description</label>
                      <div className="flex gap-1" role="tablist" aria-label="Description mode">
                        {(["write", "preview"] as const).map((tab) => (
                          <button
                            key={tab}
                            type="button"
                            role="tab"
                            aria-selected={descTab === tab}
                            className="chip"
                            data-on={descTab === tab}
                            onClick={() => setDescTab(tab)}
                          >
                            {tab}
                          </button>
                        ))}
                      </div>
                    </div>
                    {descTab === "write" ? (
                      <>
                        <textarea
                          id="ed-desc"
                          className="field mt-2 h-32"
                          value={desc}
                          onChange={(e) => setDesc(e.target.value)}
                          maxLength={5e3}
                          placeholder="**Bold**, *italic*, - lists, [links](https://…)"
                        />
                        <span className="label-caps mt-1 block">Markdown — preview before saving</span>
                      </>
                    ) : (
                      <div className="panel mt-2 min-h-32 rounded-xl p-4" role="tabpanel">
                        {desc.trim() ? (
                          <Markdown source={desc} />
                        ) : (
                          <span className="label-caps text-dim">Nothing to preview yet.</span>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>
              {errors.details && (
                <p className="mt-4 text-[13px] text-danger" role="alert">{errors.details}</p>
              )}
              <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-hairline pt-4">
                <button type="submit" className="btn btn-primary" disabled={savingDetails || creatingBusy || !saveable || (!creating && !dirty)} data-busy={savingDetails || creatingBusy || undefined}>
                  {creating ? (creatingBusy ? "Creating…" : "Create draft") : savingDetails ? "Saving…" : "Save changes"}
                </button>
                {dirty && <span className="label-caps text-dim">unsaved changes</span>}
              </div>
            </form>

            {!creating && (
              <>
                {!isLicense && (
                  <section className="panel rounded-2xl p-6">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Preview</h2>
                      <span className="label-caps text-dim">plays before buying</span>
                    </div>
                    {showPreview ? (
                      <div className="mt-4 flex flex-wrap items-start gap-4">
                        <video
                          controls
                          preload="metadata"
                          className="max-w-md w-full rounded-lg border border-hairline"
                          src={previewSrc(product!.previewUrl) ?? undefined}
                        />
                        <div className="flex flex-col gap-2">
                          <input ref={previewInput} type="file" accept="video/mp4,video/webm" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadPreview(f); e.target.value = ""; }} />
                          <button type="button" className="btn btn-ghost" disabled={Boolean(previewUpload)} data-busy={Boolean(previewUpload) || undefined} onClick={() => previewInput.current?.click()}>
                            {previewUpload ? "Uploading…" : "Replace preview"}
                          </button>
                          <button type="button" className="btn btn-ghost" data-danger disabled={Boolean(previewUpload)} onClick={() => removePreview()}>Remove preview</button>
                        </div>
                      </div>
                    ) : (
                      <div className="mt-4 flex flex-wrap items-center gap-4">
                        <div className="flex h-40 w-40 items-center justify-center rounded-lg border border-hairline" aria-hidden>
                          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" className="text-dim">
                            <path d="M13.5 8.5 17 6.5v7l-3.5-2M3.5 5.5h10v9h-10z" stroke="currentColor" strokeWidth="1.2" strokeLinejoin="round" />
                          </svg>
                        </div>
                        <div className="flex flex-col items-start gap-2">
                          <input ref={previewInput} type="file" accept="video/mp4,video/webm" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadPreview(f); e.target.value = ""; }} />
                          <button type="button" className="btn btn-primary" disabled={Boolean(previewUpload)} data-busy={Boolean(previewUpload) || undefined} onClick={() => previewInput.current?.click()}>
                            {previewUpload ? "Uploading…" : "Upload preview"}
                          </button>
                          <span className="label-caps text-dim">mp4 · webm — uploads straight to storage</span>
                        </div>
                      </div>
                    )}
                    {previewUpload && <UploadMeter upload={previewUpload} />}
                    {errors.preview && <p className="mt-4 text-[13px] text-danger" role="alert">{errors.preview}</p>}
                  </section>
                )}

                <section className="panel rounded-2xl p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Files ({displayFiles.length})</h2>
                      <p className="mt-1 text-[13px] text-dim">
                        {isLicense
                          ? "Optional installer or files unlocked in the library after purchase or claim."
                          : "What buyers download after payment — zip, mp3, wav, png, jpg or webp."}
                      </p>
                    </div>
                    <input ref={fileInput} type="file" accept=".zip,application/zip,application/x-zip-compressed,audio/mpeg,audio/wav,image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadMaterial(f); e.target.value = ""; }} />
                    <button type="button" className="btn btn-ghost shrink-0" disabled={Boolean(materialUpload)} data-busy={Boolean(materialUpload) || undefined} onClick={() => fileInput.current?.click()}>
                      {materialUpload ? "Uploading…" : "Add file"}
                    </button>
                  </div>
                  {displayFiles.length === 0 ? (
                    <p className="mt-4 rounded-xl border border-dashed border-hairline px-4 py-6 text-center text-[13.5px] text-dim">
                      No files attached yet.
                    </p>
                  ) : (
                    <ul className="mt-4 divide-y divide-hairline overflow-hidden rounded-xl border border-hairline">
                      {displayFiles.map((f) => (
                        <li key={f.id} className="flex items-center justify-between gap-3 px-3 py-2">
                          <span className="min-w-0 truncate text-ink">{f.name}</span>
                          <span className="flex shrink-0 items-center gap-2">
                            {f.sizeBytes != null && <span className="tnum label-caps">{(f.sizeBytes / 1024 / 1024).toFixed(1)} MB</span>}
                            <button type="button" className="btn btn-ghost" onClick={() => deleteFile(f.id)}>Remove</button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                  {materialUpload && <UploadMeter upload={materialUpload} />}
                  {errors.files && <p className="mt-3 text-[13px] text-danger" role="alert">{errors.files}</p>}
                </section>
              </>
            )}
          </div>

          {!creating && (
            <aside className="min-w-0 space-y-6">
              {isLicense ? (
                <section className="panel rounded-2xl p-6">
                  <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Managed on app</h2>
                  <p className="mt-2 text-[13px] text-dim">
                    Thumbnail, description, features, and tags live on the app page — this screen only holds pricing and installer files.
                  </p>
                  {linkedApp && (
                    <Link to={`/admin/apps/${linkedApp.id}`} className="btn btn-ghost mt-4 w-full">
                      Open {linkedApp.name}
                    </Link>
                  )}
                </section>
              ) : (
                <>
                  <section className="panel rounded-2xl p-6">
                    <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Cover</h2>
                    <p className="mt-1 text-[13px] text-dim">Art shown on storefront cards and in the library.</p>
                    <div className="mt-4">
                      {product!.thumbnailUrl ? (
                        <img src={product!.thumbnailUrl} alt={`Cover art for ${product!.title}`} className="aspect-square w-full rounded-xl border border-hairline object-cover" />
                      ) : (
                        <div className="flex aspect-square w-full items-center justify-center rounded-xl border border-hairline" aria-hidden>
                          <svg width="24" height="24" viewBox="0 0 20 20" fill="none" className="text-dim">
                            <rect x="3" y="4" width="14" height="12" rx="1.5" stroke="currentColor" strokeWidth="1.2" />
                            <circle cx="7.5" cy="8.5" r="1.4" stroke="currentColor" strokeWidth="1.2" />
                            <path d="m4.5 14 4-4 2.5 2.5 2-2 2.5 3" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" />
                          </svg>
                        </div>
                      )}
                      <input ref={thumbInput} type="file" accept="image/png,image/jpeg,image/webp" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadThumb(f); e.target.value = ""; }} />
                      <div className="mt-3 flex flex-wrap items-center gap-2">
                        <button type="button" className={`btn ${product!.thumbnailUrl ? "btn-ghost" : "btn-primary"}`} disabled={Boolean(thumbUpload)} data-busy={Boolean(thumbUpload) || undefined} onClick={() => thumbInput.current?.click()}>
                          {thumbUpload ? "Uploading…" : product!.thumbnailUrl ? "Replace cover" : "Upload cover"}
                        </button>
                        <span className="label-caps text-dim">png · jpg · webp</span>
                      </div>
                    </div>
                    {thumbUpload && <UploadMeter upload={thumbUpload} />}
                    {errors.cover && <p className="mt-4 text-[13px] text-danger" role="alert">{errors.cover}</p>}
                  </section>

                  <section className="panel rounded-2xl p-6">
                    <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Tags</h2>
                    <p className="mt-1 text-[13px] text-dim">Group this pack with related items in the storefront.</p>
                    <div className="mt-4 flex flex-wrap gap-2" aria-busy={savingTags || undefined}>
                      {tags.map((t) => {
                        const on = tagIds.includes(t.id);
                        return (
                          <label key={t.id} className="chip cursor-pointer" data-on={on}>
                            <input type="checkbox" checked={on} disabled={savingTags || addingTag} className="sr-only" onChange={(e) => toggleTag(t.id, e.target.checked)} />
                            {t.name}
                          </label>
                        );
                      })}
                      {tags.length === 0 && <span className="label-caps text-dim">no tags yet — create some on the tags page</span>}
                    </div>
                    {errors.tags && <p className="mt-3 text-[13px] text-danger" role="alert">{errors.tags}</p>}
                    <div className="mt-4 flex gap-2">
                      <label className="sr-only" htmlFor="ed-newtag">New tag name</label>
                      <input id="ed-newtag" className="field min-w-0 flex-1" value={newTag} onChange={(e) => setNewTag(e.target.value)} placeholder="Create tag" />
                      <button type="button" className="btn btn-ghost shrink-0" disabled={addingTag || !newTag.trim()} data-busy={addingTag || undefined} onClick={() => addTag()}>Add</button>
                    </div>
                  </section>
                </>
              )}

              <section className="rounded-2xl border border-danger/40 p-6">
                <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-danger uppercase">Danger zone</h2>
                <p className="mt-2 text-[13px] text-dim">
                  {isLicense
                    ? "Deletes this tier and its files. Orders block the delete; existing licenses stay active."
                    : "Deletes the storefront pack, its files and its tag links. Items with order history cannot be deleted."}
                </p>
                <button type="button" className="btn btn-primary mt-4 w-full" data-danger disabled={deletingProduct} data-busy={deletingProduct || undefined} onClick={() => deleteProduct()}>
                  {deletingProduct ? "Deleting…" : isLicense ? "Delete tier" : "Delete asset"}
                </button>
                {errors.danger && <p className="mt-3 text-[13px] text-danger" role="alert">{errors.danger}</p>}
              </section>
            </aside>
          )}
        </div>
      </div>

      {busyUpload && <span className="sr-only" aria-live="polite">Upload in progress</span>}
      {dirty && !creating && <span className="sr-only" aria-live="polite">Asset has unsaved changes</span>}
    </>
  );
}

function UploadMeter({ upload }: { upload: UploadState }) {
  const pct = upload.progress;
  return (
    <div className="mt-4 max-w-md">
      <div className="label-caps text-dim" role="status" aria-live="polite">
        uploading {upload.name}{pct !== null ? ` — ${pct}%` : "…"}
      </div>
      <div
        className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-panel2"
        role="progressbar"
        aria-label={`Uploading ${upload.name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct ?? undefined}
      >
        <div
          className={`h-full rounded-full bg-accent${pct === null ? " animate-pulse" : " transition-[width] duration-150"}`}
          style={{ width: pct !== null ? `${Math.max(2, Math.min(100, pct))}%` : "35%" }}
        />
      </div>
    </div>
  );
}

/** PUT the bytes straight to storage — no credentials, Content-Type must match
 *  the signed value. XHR (not fetch) so a large pack upload reports progress. */
export function uploadToBucket(
  uploadUrl: string,
  file: File,
  contentType: string,
  onProgress: (pct: number | null) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl);
    xhr.setRequestHeader("Content-Type", contentType);
    xhr.upload.onprogress = (e) => {
      onProgress(e.lengthComputable && e.total > 0 ? Math.round((e.loaded / e.total) * 100) : null);
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve();
      else reject(new Error("Upload failed"));
    };
    xhr.onerror = () => reject(new Error("Upload failed"));
    xhr.onabort = () => reject(new Error("Upload failed"));
    xhr.send(file);
  });
}
