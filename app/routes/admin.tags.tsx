import type { Route } from "./+types/admin.tags";
import { useState } from "react";
import { useLoaderData, useRevalidator } from "react-router";
import { adminCreateTag, adminDeleteTag, adminRenameTag, adminTags, type AdminTag } from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { useConfirm, useToast } from "../components/admin-ux";

/** Tag registry: create, rename, retire. The tag list carries its own usage
 *  counts, so the desk no longer downloads every product to count them. */
export async function clientLoader() {
  try {
    return { tags: await adminTags(), error: false } as const;
  } catch {
    return { tags: [], error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Tags" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="flex items-baseline justify-between">
        <div className="skeleton h-8 w-32" />
        <div className="skeleton h-9 w-24" />
      </div>
      <div className="mt-8 panel rounded-2xl p-6">
        <div className="space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-11" />
          ))}
        </div>
        <div className="skeleton mt-5 h-9 w-28" />
      </div>
    </>
  );
}

export default function AdminTags() {
  const { tags, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [pendingIds, setPendingIds] = useState<Record<number, true>>({});
  const [adding, setAdding] = useState(false);
  const [addError, setAddError] = useState<string | null>(null);
  const [newTag, setNewTag] = useState("");
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameValue, setRenameValue] = useState("");
  const { ask, dialog } = useConfirm();
  const { show, toast } = useToast();
  // optimistic overlays: the row answers the click at once, the loader's truth
  // reconciles on revalidate, and a failure drops the overlay + says why.
  const [renamed, setRenamed] = useState<Record<number, string>>({});
  const [removed, setRemoved] = useState<Record<number, true>>({});
  const [added, setAdded] = useState<AdminTag[]>([]);
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);

  const shown = (t: AdminTag) => renamed[t.id] ?? t.name;
  const visible = [...tags.filter((t) => !removed[t.id]), ...added];

  const markPending = (id: number, on: boolean) =>
    setPendingIds((p) => {
      const next = { ...p };
      if (on) next[id] = true;
      else delete next[id];
      return next;
    });

  function addTag(e: React.FormEvent) {
    e.preventDefault();
    const n = newTag.trim();
    if (!n || adding) return;
    const tempId = -Date.now();
    setAdding(true);
    setAddError(null);
    setNewTag("");
    setAdded((a) => [...a, { id: tempId, name: n, productCount: 0 }]);
    void (async () => {
      try {
        await adminCreateTag({ name: n });
        show(`Created "${n}"`);
        setAdded((a) => a.filter((t) => t.id !== tempId));
        revalidator.revalidate();
      } catch (err) {
        setAdded((a) => a.filter((t) => t.id !== tempId));
        setNewTag(n);
        setAddError(friendlyError(err, "That tag didn't save. Try again."));
      } finally {
        setAdding(false);
      }
    })();
  }

  function rename(t: AdminTag) {
    const n = renameValue.trim();
    if (!n || n === t.name) {
      setRenaming(null);
      return;
    }
    setRenaming(null);
    setRowError(null);
    setRenamed((r) => ({ ...r, [t.id]: n }));
    markPending(t.id, true);
    void (async () => {
      try {
        await adminRenameTag(t.id, n);
        show("Renamed");
        revalidator.revalidate();
      } catch (err) {
        setRowError({ id: t.id, message: friendlyError(err, "That rename didn't save. Try again.") });
        setRenamed((r) => {
          const next = { ...r };
          delete next[t.id];
          return next;
        });
      } finally {
        markPending(t.id, false);
      }
    })();
  }

  const removeTag = (t: AdminTag) =>
    ask({
      title: `Delete tag "${t.name}"?`,
      body: "Products keep their other tags; this tag detaches from all of them.",
      confirmLabel: "Delete tag",
      danger: true,
      action: () => {
        setRowError(null);
        setRemoved((r) => ({ ...r, [t.id]: true }));
        void (async () => {
          try {
            await adminDeleteTag(t.id);
            show("Tag deleted");
            revalidator.revalidate();
          } catch (err) {
            setRowError({ id: t.id, message: friendlyError(err, "That tag didn't delete. Try again.") });
            setRemoved((r) => {
              const next = { ...r };
              delete next[t.id];
              return next;
            });
          }
        })();
      },
    });

  function startRename(t: AdminTag) {
    setRenaming(t.id);
    setRenameValue(t.name);
  }

  return (
    <>
      {toast}
      {dialog}
      <div className="flex flex-wrap items-baseline justify-between gap-4">
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Tags</h1>
      </div>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load tags
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
        </p>
      )}

      <div className="mt-6 panel rounded-2xl p-6">
        <form className="flex flex-wrap items-center gap-2 pb-5" onSubmit={addTag}>
          <label className="sr-only" htmlFor="new-tag">New tag name</label>
          <input
            id="new-tag"
            className="field max-w-xs"
            value={newTag}
            onChange={(e) => setNewTag(e.target.value)}
            placeholder="New tag name"
            maxLength={50}
          />
          <button type="submit" className="btn btn-primary" disabled={adding || !newTag.trim()} data-busy={adding || undefined}>Add tag</button>
        </form>
        {addError && <p className="-mt-3 mb-4 text-[13px] text-danger" role="alert">{addError}</p>}
        {visible.length === 0 && !error ? (
          <p className="text-dim">No tags yet.</p>
        ) : (
          <ul className="divide-y divide-hairline border-t border-hairline">
            {visible.map((t) => {
              const pending = pendingIds[t.id] || t.id < 0;
              return (
                <li key={t.id} className="py-3" aria-busy={pending || undefined}>
                  <div className="flex flex-wrap items-center gap-3">
                    {renaming === t.id ? (
                      <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); rename(t); }}>
                        <label className="sr-only" htmlFor={`rename-${t.id}`}>Rename tag</label>
                        <input
                          id={`rename-${t.id}`}
                          className="field flex-1"
                          value={renameValue}
                          autoFocus
                          maxLength={50}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Element | null)) setRenaming(null); }}
                        />
                        <button type="submit" className="btn btn-primary" disabled={!renameValue.trim()}>Save</button>
                      </form>
                    ) : (
                      <>
                        <span className="min-w-0 flex-1 truncate text-ink">{shown(t)}</span>
                        <span className="label-caps text-dim">
                          {t.id < 0
                            ? "saving…"
                            : t.productCount === 0
                              ? "unused"
                              : `on ${t.productCount} product${t.productCount === 1 ? "" : "s"}`}
                        </span>
                        <button type="button" className="btn btn-ghost" disabled={pending} onClick={() => startRename(t)}>Rename</button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          data-danger
                          disabled={pending}
                          onClick={() => removeTag(t)}
                          aria-label={`Delete tag ${t.name}`}
                        >
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                  {rowError?.id === t.id && (
                    <p className="mt-2 text-[13px] text-danger" role="alert">{rowError.message}</p>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <p className="label-caps border-t border-hairline pt-4 text-dim">tags group related packs and filter the catalog</p>
      </div>
    </>
  );
}
