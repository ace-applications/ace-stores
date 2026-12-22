import type { Route } from "./+types/admin.users";
import { useEffect, useState } from "react";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { adminSetUserRole, adminSetUserStatus, adminUsers, type AdminUserRow } from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { useConfirm, useToast } from "../components/admin-ux";

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const q = new URL(request.url).searchParams.get("q") ?? "";
  try {
    return { users: (await adminUsers(q)).users, q, error: false } as const;
  } catch {
    return { users: [] as AdminUserRow[], q, error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Users" }, { name: "robots", content: "noindex, nofollow" }];
}

export default function AdminUsers() {
  const { users, q, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(q);
  const [busy, setBusy] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const { show, toast } = useToast();

  useEffect(() => {
    const t = setTimeout(() => {
      const trimmed = search.trim();
      if (trimmed === q) return;
      const next = new URLSearchParams(searchParams);
      if (trimmed) next.set("q", trimmed);
      else next.delete("q");
      setSearchParams(next, { replace: true });
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- URL is the state
  }, [search, q]);

  async function run(id: string, fn: () => Promise<unknown>, done: string) {
    setBusy(id);
    setRowError(null);
    try {
      await fn();
      show(done);
      revalidator.revalidate();
    } catch (err) {
      setRowError(friendlyError(err, "That didn't save."));
    } finally {
      setBusy(null);
    }
  }

  function toggleStatus(row: AdminUserRow) {
    const next = row.status === "active" ? "suspended" : "active";
    ask({
      title: `${next === "suspended" ? "Suspend" : "Restore"} ${row.email}?`,
      body: next === "suspended" ? "Every browser and desktop session for this account is revoked." : "The account can sign in again.",
      confirmLabel: next === "suspended" ? "Suspend" : "Restore",
      danger: next === "suspended",
      action: () => void run(row.id, () => adminSetUserStatus(row.id, next), next === "suspended" ? "User suspended" : "User restored"),
    });
  }

  function changeRole(row: AdminUserRow, role: "customer" | "admin" | "super_admin") {
    if (role === row.role) return;
    ask({
      title: `Set ${row.email} to ${role}?`,
      confirmLabel: "Change role",
      danger: role === "customer",
      action: () => void run(row.id, () => adminSetUserRole(row.id, role), "Role updated"),
    });
  }

  return (
    <>
      {dialog}
      {toast}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Users</h1>
          <p className="mt-1 text-[13.5px] text-dim">ACE accounts, roles, and suspensions.</p>
        </div>
        <label className="field flex max-w-xs items-center gap-2 py-1.5">
          <span className="sr-only">Search users</span>
          <input className="w-full bg-transparent text-ink outline-none" placeholder="Search email, name, id…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </label>
      </div>

      {(error || rowError) && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          {rowError ?? "Failed to load users"}
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
        </p>
      )}

      <div className="mt-6 space-y-3">
        {!error && users.length === 0 ? (
          <div className="panel rounded-2xl p-6 text-dim">No users match.</div>
        ) : (
          users.map((row) => (
            <article key={row.id} className="panel rounded-2xl p-4" aria-busy={busy === row.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate text-[14.5px] text-ink">{row.email}</span>
                    <span className="chip" data-on={row.role === "admin"}>{row.role}</span>
                    <span className="chip" data-on={row.status === "active"}>{row.status}</span>
                  </div>
                  <p className="mt-1 text-[13px] text-dim">{row.displayName} · {row.licenseCount} license{row.licenseCount === 1 ? "" : "s"} · {row.deviceCount} device{row.deviceCount === 1 ? "" : "s"}</p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    className="field"
                    value={row.role === "admin" ? "admin" : "customer"}
                    disabled={busy !== null}
                    onChange={(e) => changeRole(row, e.target.value as "customer" | "admin" | "super_admin")}
                    aria-label={`Role for ${row.email}`}
                  >
                    <option value="customer">customer</option>
                    <option value="admin">admin</option>
                  </select>
                  <button type="button" className={`btn btn-ghost ${row.status === "active" ? "text-danger" : ""}`} disabled={busy !== null} onClick={() => toggleStatus(row)}>
                    {row.status === "active" ? "suspend" : "restore"}
                  </button>
                </div>
              </div>
            </article>
          ))
        )}
      </div>
    </>
  );
}
