import type { Route } from "./+types/admin._index";
import { useState } from "react";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { formatPrice } from "../data/products";
import { adminApproveOrder, adminOrders, adminRejectOrder, adminStats } from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { useConfirm, useToast } from "../components/admin-ux";

/** Overview = counted where the data lives; lists are paged, so the dashboard
 *  reads totals and only the queue it displays. */
export async function clientLoader() {
  try {
    const [stats, pending] = await Promise.all([
      adminStats(),
      adminOrders({ status: "pending_payment", limit: 5 }),
    ]);
    return { stats, pending: pending.rows, pendingTotal: pending.total, error: false } as const;
  } catch {
    return { stats: null, pending: [], pendingTotal: 0, error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  // Private surface — nothing here belongs in an index.
  return [{ title: "Admin — Overview" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-8 w-48" />
      <div className="mt-6 grid grid-cols-2 gap-4">
        {[0, 1].map((i) => (
          <div key={i} className="panel rounded-2xl p-5">
            <div className="skeleton h-4 w-20" />
            <div className="skeleton mt-3 h-8 w-16" />
          </div>
        ))}
      </div>
      <div className="mt-8 panel rounded-2xl p-6">
        <div className="skeleton h-5 w-40" />
        <div className="mt-5 space-y-3">
          {[0, 1, 2].map((i) => (
            <div key={i} className="skeleton h-10" />
          ))}
        </div>
      </div>
    </>
  );
}

export default function AdminOverview() {
  const { stats, pending, pendingTotal, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  // per-row optimistic removal: a confirmed decision slides the row out at
  // once; revalidation swaps in the server queue and totals.
  const [resolved, setResolved] = useState<Record<number, true>>({});
  const [busyId, setBusyId] = useState<number | null>(null);
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);
  const { ask, dialog } = useConfirm();
  const { show, toast } = useToast();

  const displayed = pending.filter((o) => !resolved[o.id]);
  const optimisticGone = pending.length - displayed.length;
  const shownTotal = Math.max(0, pendingTotal - optimisticGone);

  /** every mutation: slide the row out at once, refresh, revert on failure */
  async function run(id: number, fn: () => Promise<unknown>, done?: string) {
    setBusyId(id);
    setRowError(null);
    setResolved((r) => ({ ...r, [id]: true }));
    try {
      await fn();
      if (done) show(done);
      revalidator.revalidate();
    } catch (e) {
      setRowError({ id, message: friendlyError(e, "That didn't save. Try again.") });
      setResolved((r) => {
        const next = { ...r };
        delete next[id];
        return next;
      });
    } finally {
      setBusyId(null);
    }
  }

  const approve = (o: { id: number }) =>
    ask({
      title: `Approve payment for order #${o.id}?`,
      body: "Check the transfer landed first. Approving unlocks the buyer's downloads and grants any licenses this order carries — undoing it means revoking.",
      confirmLabel: "Approve",
      action: () => void run(o.id, () => adminApproveOrder(o.id), "Approved"),
    });

  const reject = (o: { id: number }) =>
    ask({
      title: `Reject order #${o.id}?`,
      confirmLabel: "Reject",
      danger: true,
      action: () => void run(o.id, () => adminRejectOrder(o.id), "Rejected"),
    });

  return (
    <>
      {dialog}
      {toast}
      {error ? (
        <p className="flex flex-wrap items-center gap-3 text-danger">
          Failed to load admin data
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>
            Retry
          </button>
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-4">
            <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Overview</h1>
            <Link to="/admin/orders" className="btn btn-ghost">
              All orders
            </Link>
          </div>

          <div className="mt-6 grid grid-cols-2 gap-4">
            <div className="panel rounded-2xl p-5">
              <div className="label-caps">Awaiting payment check</div>
              <div className="tnum mt-2 font-display text-3xl font-bold text-ink" aria-live={shownTotal > 0 ? "polite" : undefined}>
                {shownTotal}
              </div>
            </div>
            <div className="panel rounded-2xl p-5">
              <div className="label-caps">Collected (paid)</div>
              <div className="tnum mt-2 font-display text-3xl font-bold text-ink">
                {formatPrice(stats?.orders.revenue ?? 0)}
              </div>
            </div>
          </div>

          <section className="mt-6 panel rounded-2xl p-6" aria-busy={busyId !== null}>
            <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">
              Payment queue
            </h2>
            {shownTotal === 0 ? (
              <p className="mt-4 text-dim">Nothing waiting — the desk is clear.</p>
            ) : (
              <ul className="mt-4 divide-y divide-hairline">
                {displayed.map((o) => (
                  <li key={o.id} className="py-3" aria-busy={busyId === o.id}>
                    <div className="flex flex-wrap items-center gap-3">
                      <Link to={`/admin/orders/${o.id}`} className="font-display font-bold text-ink">
                        #{o.id}
                      </Link>
                      <span className="min-w-0 flex-1 truncate text-[13.5px] text-dim">{o.user.email}</span>
                      <span className="tnum text-ink">{formatPrice(o.totalPrice)}</span>
                      <span className="flex gap-2">
                        <button className="btn btn-primary" disabled={busyId === o.id} data-busy={busyId === o.id || undefined} onClick={() => approve(o)}>
                          Approve
                        </button>
                        <button className="btn btn-ghost" disabled={busyId === o.id} data-busy={busyId === o.id || undefined} onClick={() => reject(o)}>
                          Reject
                        </button>
                      </span>
                    </div>
                    {rowError?.id === o.id && (
                      <p className="mt-2 text-[13px] text-danger" role="alert">{rowError.message}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {shownTotal > displayed.length && (
              <p className="mt-3 label-caps text-dim">+{shownTotal - displayed.length} more waiting — see all orders</p>
            )}
          </section>
        </>
      )}
    </>
  );
}
