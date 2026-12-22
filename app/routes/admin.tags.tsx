import type { Route } from "./+types/admin.tags";
import { useEffect, useState } from "react";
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
      <div className="skeleton h-8 w-32" />
      <div className="skeleton mt-3 h-4 w-64" />
      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="panel rounded-2xl p-6">
          <div className="skeleton h-5 w-24" />
          <div className="mt-5 space-y-3">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="skeleton h-12" />
            ))}
          </div>
        </div>
        <div className="panel h-48 rounded-2xl" />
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
  // optimistic overlays: the row answers the click at once and stays on screen
  // until the loader's truth matches it, so a fast reply cannot make the change
  // blink out and back. A failure drops the overlay and says why.
  const [renamed, setRenamed] = useState<Record<number, string>>({});
  const [removed, setRemoved] = useState<Record<number, true>>({});
  const [added, setAdded] = useState<AdminTag[]>([]);
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);

  // drop an optimistic row once the loader carries its real id
  useEffect(() => {
    if (added.length === 0) return;
    const known = new Set(tags.map((t) => t.id));
    setAdded((list) => {
      const next = list.filter((t) => t.id < 0 || !known.has(t.id));
      return next.length === list.length ? list : next;
    });
  }, [tags, added.length]);

  // drop a rename overlay once the loader carries the new name
  useEffect(() => {
    setRenamed((r) => {
      let changed = false;
      const next = { ...r };
      for (const t of tags) {
        if (next[t.id] !== undefined && next[t.id] === t.name) {
          delete next[t.id];
          changed = true;
        }
      }
      return changed ? next : r;
    });
  }, [tags]);

  // forget delete overlays for tags the loader no longer has
  useEffect(() => {
    setRemoved((r) => {
      const ids = new Set(tags.map((t) => t.id));
      let changed = false;
      const next = { ...r };
      for (const id of Object.keys(next)) {
        if (!ids.has(Number(id))) {
          delete next[Number(id)];
          changed = true;
        }
      }
      return changed ? next : r;
    });
  }, [tags]);

  const shown = (t: AdminTag) => renamed[t.id] ?? t.name;
  const optimisticIds = new Set(added.map((t) => t.id));
  const visible = [...tags.filter((t) => !removed[t.id] && !optimisticIds.has(t.id)), ...added];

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
        const created = await adminCreateTag({ name: n });
        // swap the temp id for the real one and keep the row until the loader
        // returns it; dropping it here makes the new tag blink away first.
        setAdded((a) => a.map((t) => (t.id === tempId ? { ...created, productCount: 0 } : t)));
        show(`Created "${created.name}"`);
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
      body: "Assets and apps keep their other tags; this tag detaches from all of them.",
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
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Tags</h1>
      <p className="mt-2 max-w-[60ch] text-dim">
        Group assets and apps. Assets use tags for the assets filters; apps use them for the Apps
        filters only.
      </p>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load tags
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
        </p>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <section className="panel min-w-0 rounded-2xl p-6" aria-labelledby="tags-list">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="tags-list" className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">All tags</h2>
            <span className="label-caps tnum text-dim">
              {visible.length} tag{visible.length === 1 ? "" : "s"}
            </span>
          </div>

          {visible.length === 0 && !error ? (
            <p className="mt-4 rounded-xl border border-dashed border-hairline px-4 py-8 text-center text-[13.5px] text-dim">
              No tags yet. Add the first one from the New tag panel.
            </p>
          ) : (
            <ul className="mt-2 divide-y divide-hairline">
              {visible.map((t) => {
                const pending = pendingIds[t.id] || t.id < 0;
                return (
                  <li key={t.id} className="py-4" aria-busy={pending || undefined}>
                    {renaming === t.id ? (
                      <form className="flex min-w-0 items-center gap-2" onSubmit={(e) => { e.preventDefault(); rename(t); }}>
                        <label className="sr-only" htmlFor={`rename-${t.id}`}>Rename tag</label>
                        <input
                          id={`rename-${t.id}`}
                          className="field min-w-0 flex-1"
                          value={renameValue}
                          autoFocus
                          maxLength={50}
                          onChange={(e) => setRenameValue(e.target.value)}
                          onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Element | null)) setRenaming(null); }}
                        />
                        <button type="submit" className="btn btn-primary shrink-0" disabled={!renameValue.trim()}>Save</button>
                      </form>
                    ) : (
                      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                        <div className="min-w-0">
                          <span className="block truncate text-ink">{shown(t)}</span>
                          <span className="label-caps mt-1 block text-dim">
                            {t.id < 0
                              ? "saving…"
                              : (t.productCount ?? 0) === 0 && (t.appCount ?? 0) === 0
                                ? "unused"
                                : [
                                    (t.productCount ?? 0) > 0
                                      ? `on ${t.productCount} asset${t.productCount === 1 ? "" : "s"}`
                                      : null,
                                    (t.appCount ?? 0) > 0
                                      ? `on ${t.appCount} app${t.appCount === 1 ? "" : "s"}`
                                      : null,
                                  ]
                                    .filter(Boolean)
                                    .join(" · ")}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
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
                        </div>
                      </div>
                    )}
                    {rowError?.id === t.id && (
                      <p className="mt-2 text-[13px] text-danger" role="alert">{rowError.message}</p>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        <aside className="min-w-0 space-y-6">
          <section className="panel rounded-2xl p-6" aria-labelledby="tags-new">
            <h2 id="tags-new" className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">New tag</h2>
            <p className="mt-1 text-[13px] text-dim">Name the label, then attach it to assets or apps from their editor.</p>
            <form className="mt-4" onSubmit={addTag}>
              <label className="sr-only" htmlFor="new-tag">New tag name</label>
              <input
                id="new-tag"
                className="field w-full"
                value={newTag}
                onChange={(e) => setNewTag(e.target.value)}
                placeholder="New tag name"
                maxLength={50}
              />
              <button type="submit" className="btn btn-primary mt-3 w-full" disabled={adding || !newTag.trim()} data-busy={adding || undefined}>
                {adding ? "Adding…" : "Add tag"}
              </button>
            </form>
            {addError && <p className="mt-3 text-[13px] text-danger" role="alert">{addError}</p>}
            <p className="label-caps mt-4 border-t border-hairline pt-4 text-dim">new tags start unused until an asset or app carries them</p>
          </section>
        </aside>
      </div>
    </>
  );
}
