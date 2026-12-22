import type { Route } from "./+types/admin.licenses";
import { useState } from "react";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
import {
  adminApps,
  adminAssignLicense,
  adminLicenses,
  adminSetLicenseStatus,
  type AdminApp,
  type AdminLicense,
} from "../lib/admin-api";
import { formatDay } from "../data/products";
import { friendlyError } from "../lib/errors";
import { useConfirm, useToast } from "../components/admin-ux";

const PAGE = 20;

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const params = new URL(request.url).searchParams;
  const page = Math.max(0, Math.trunc(Number(params.get("page") ?? 0)) || 0);
  try {
    const [licenses, apps] = await Promise.all([
      adminLicenses({ limit: PAGE, offset: page * PAGE }),
      adminApps(),
    ]);
    return { licenses: licenses.rows, total: licenses.total, apps, page, error: false } as const;
  } catch {
    return { licenses: [] as AdminLicense[], total: 0, apps: [] as AdminApp[], page, error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Licenses" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-8 w-36" />
      <div className="panel mt-6 h-40 rounded-2xl" />
      <div className="mt-4 space-y-3">
        {[0, 1, 2].map((i) => <div key={i} className="panel h-20 rounded-2xl" />)}
      </div>
    </>
  );
}

export default function AdminLicenses() {
  const { licenses, total, apps, page, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [, setSearchParams] = useSearchParams();
  const { ask, dialog } = useConfirm();
  const { show, toast } = useToast();
  const [email, setEmail] = useState("");
  const [appId, setAppId] = useState(apps[0]?.appId ?? "");
  const [plan, setPlan] = useState<"free" | "pro">("pro");
  const [busy, setBusy] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const pageCount = Math.max(1, Math.ceil(total / PAGE));

  async function assign(e: React.FormEvent) {
    e.preventDefault();
    if (!email.trim() || !appId) return;
    setBusy("assign");
    setFormError(null);
    try {
      await adminAssignLicense({ email: email.trim(), appId, plan });
      setEmail("");
      show("License assigned");
      revalidator.revalidate();
    } catch (err) {
      setFormError(friendlyError(err, "Couldn't assign that license."));
    } finally {
      setBusy(null);
    }
  }

  function toggle(row: AdminLicense) {
    const next = row.status === "active" ? "revoked" : "active";
    ask({
      title: `${next === "revoked" ? "Revoke" : "Restore"} ${row.app?.name ?? row.app?.appId ?? "app"} for ${row.user?.email ?? row.userId}?`,
      body:
        next === "revoked"
          ? "The desktop app loses this license on its next check, and its device activations are revoked."
          : "The license becomes usable again. Devices must re-activate.",
      confirmLabel: next === "revoked" ? "Revoke" : "Restore",
      danger: next === "revoked",
      action: () => {
        setBusy(row.id);
        void adminSetLicenseStatus(row.id, next)
          .then(() => {
            show(next === "revoked" ? "License revoked" : "License restored");
            revalidator.revalidate();
          })
          .catch((err) => setFormError(friendlyError(err, "That didn't save.")))
          .finally(() => setBusy(null));
      },
    });
  }

  return (
    <>
      {dialog}
      {toast}
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Licenses</h1>
      <p className="mt-1 text-[13.5px] text-dim">Desktop app unlocks, assigned by orders or by hand.</p>

      <form className="panel mt-6 rounded-2xl p-5" onSubmit={(e) => void assign(e)}>
        <h2 className="label-caps">assign a license</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_8rem_auto] sm:items-end">
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-dim">Buyer email</span>
            <input className="field w-full" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-dim">App</span>
            <select className="field w-full" value={appId} onChange={(e) => setAppId(e.target.value)} required>
              {apps.map((a) => <option key={a.id} value={a.appId}>{a.name}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[13px] text-dim">Plan</span>
            <select className="field w-full" value={plan} onChange={(e) => setPlan(e.target.value as "free" | "pro")}>
              <option value="free">Free</option>
              <option value="pro">Pro</option>
            </select>
          </label>
          <button type="submit" className="btn btn-primary" disabled={busy !== null || apps.length === 0} data-busy={busy === "assign" || undefined}>
            {busy === "assign" ? "assigning…" : "assign"}
          </button>
        </div>
        {apps.length === 0 && <p className="mt-3 text-[13px] text-dim">Create an app first.</p>}
        {formError && <p className="mt-3 text-[13px] text-danger" role="alert">{formError}</p>}
      </form>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load licenses
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
        </p>
      )}

      <div className="mt-6 space-y-3">
        {!error && licenses.length === 0 ? (
          <div className="panel rounded-2xl p-6 text-dim">No licenses yet. Buyers get them from app purchases.</div>
        ) : (
          licenses.map((row) => (
            <article key={row.id} className="panel rounded-2xl p-4" aria-busy={busy === row.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[14.5px] text-ink">{row.app?.name ?? row.app?.appId ?? "app"}</span>
                    <span className="chip" data-on={row.plan === "pro"}>{row.plan}</span>
                    <span className="chip" data-on={row.status === "active"}>{row.status}</span>
                  </div>
                  <p className="mt-1 truncate text-[13px] text-dim">{row.user?.name} · {row.user?.email ?? row.userId}</p>
                  <p className="mt-0.5 text-[12px] text-faint">starts {formatDay(row.startsAt)}</p>
                </div>
                <button
                  type="button"
                  className={`btn ${row.status === "active" ? "btn-ghost text-danger" : "btn-ghost"}`}
                  disabled={busy !== null}
                  onClick={() => toggle(row)}
                >
                  {row.status === "active" ? "revoke" : "restore"}
                </button>
              </div>
            </article>
          ))
        )}
      </div>

      {total > PAGE && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <span className="label-caps tnum">licenses {page * PAGE + 1}–{page * PAGE + licenses.length} of {total}</span>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost" disabled={page === 0} onClick={() => setSearchParams({ page: String(page - 1) }, { replace: true })}>previous</button>
            <button type="button" className="btn btn-ghost" disabled={page + 1 >= pageCount} onClick={() => setSearchParams({ page: String(page + 1) }, { replace: true })}>next</button>
          </div>
        </div>
      )}
    </>
  );
}
