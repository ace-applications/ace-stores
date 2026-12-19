import type { Route } from "./+types/admin.orders._index";
import { useEffect, useState } from "react";
import { Link, useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { formatDate, formatPrice } from "../data/products";
import {
  adminApproveOrder,
  adminOrders,
  adminRejectOrder,
  adminRevokeOrder,
  adminStats,
} from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { useConfirm, useToast } from "../components/admin-ux";

const PAGE = 10;

/** One page of the queue. Status and search are the service's job now — a
 *  client-side filter would only see the page that happens to be loaded. */
export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const params = new URL(request.url).searchParams;
  const status = params.get("status") ?? "all";
  const q = params.get("q") ?? "";
  const page = Math.max(0, Math.trunc(Number(params.get("page") ?? 0)) || 0);
  try {
    const [orders, stats] = await Promise.all([
      adminOrders({ status, q, limit: PAGE, offset: page * PAGE }),
      adminStats(),
    ]);
    return { orders: orders.rows, total: orders.total, stats, status, q, page, error: false } as const;
  } catch {
    return { orders: [], total: 0, stats: null, status, q, page, error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Orders" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="flex items-baseline justify-between">
        <div className="skeleton h-8 w-52" />
        <div className="skeleton h-9 w-24" />
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        {[112, 128, 76, 96, 88, 90].map((w, i) => (
          <div key={i} className="skeleton rounded-full" style={{ width: w, height: 32 }} aria-hidden />
        ))}
      </div>
      <div className="mt-6 space-y-4">
        {[0, 1, 2].map((i) => (
          <div key={i} className="panel rounded-2xl p-6">
            <div className="flex justify-between gap-4">
              <div className="space-y-2">
                <div className="skeleton h-4 w-24" />
                <div className="skeleton h-4 w-44" />
              </div>
              <div className="skeleton h-6 w-24" />
            </div>
            <div className="skeleton mt-5 h-4 w-56" />
          </div>
        ))}
      </div>
    </>
  );
}

const STATUSES = ["all", "pending_payment", "paid", "rejected", "expired", "revoked"] as const;

function statusLabel(s: string) {
  return s.replace(/_/g, " ");
}

export default function AdminOrdersIndex() {
  const { orders, total, stats, status: current, q, page, error } =
    useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState(q);
  const [busy, setBusy] = useState<number | null>(null);
  const [rowError, setRowError] = useState<{ id: number; message: string } | null>(null);
  const { ask, dialog } = useConfirm();
  const { show, toast } = useToast();

  /** the URL is the query: filters and paging survive a reload and a back */
  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setSearchParams(next, { replace: true });
  };

  // typing waits for a pause: every keystroke would otherwise be a query
  useEffect(() => {
    const t = setTimeout(() => {
      const trimmed = search.trim();
      if (trimmed !== q) setParam("q", trimmed || null);
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- setParam is URL state, not a value
  }, [search, q]);

  const statusCount = (s: string) =>
    stats ? ((stats.orders as Record<string, number>)[s] ?? 0) : 0;

  /** per-order optimistic status overlay — the row swipes before the network
   *  answers and revalidation swaps the server value in. */
  const [overlay, setOverlay] = useState<Record<number, string | undefined>>({});
  const displayed = orders.map((o) =>
    overlay[o.id] && overlay[o.id] !== o.status ? { ...o, status: overlay[o.id]! } : o,
  );

  /** every mutation: run, swipe the row optimistically, then refresh */
  async function run(id: number, target: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(id);
    setRowError(null);
    // INP budget (web.dev): the click is the interaction, not the round trip.
    setOverlay((o) => ({ ...o, [id]: target }));
    try {
      await fn();
      if (done) show(done);
      revalidator.revalidate();
    } catch (e) {
      setRowError({ id, message: friendlyError(e, "That didn't save. Try again.") });
      setOverlay((o) => ({ ...o, [id]: undefined }));
    } finally {
      setBusy(null);
    }
  }

  const approve = (id: number) =>
    ask({
      title: `Approve payment for order #${id}?`,
      body: "Check the transfer landed first. Approving unlocks the buyer's downloads and grants any licenses this order carries — undoing it means revoking.",
      confirmLabel: "Approve",
      action: () => void run(id, "paid", () => adminApproveOrder(id), "Approved"),
    });

  const reject = (id: number) =>
    ask({ title: `Reject order #${id}?`, confirmLabel: "Reject", danger: true, action: () => void run(id, "rejected", () => adminRejectOrder(id)) });

  const revoke = (id: number) =>
    ask({
      title: `Revoke order #${id}? Downloads stop for the buyer.`,
      body: "This kills downloads for the buyer.",
      confirmLabel: "Revoke",
      danger: true,
      action: () => void run(id, "revoked", () => adminRevokeOrder(id)),
    });

  const count = statusCount;
  const pageCount = Math.max(1, Math.ceil(total / PAGE));

  return (
    <>
      {dialog}
      {toast}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Orders</h1>
        <label className="field flex max-w-xs items-center gap-2 py-1.5">
          <span className="sr-only">Search orders</span>
          <input
            className="w-full bg-transparent text-ink outline-none"
            placeholder="Search email, #id, ref…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>

      <nav className="mt-6 flex flex-wrap gap-2" aria-label="Filter orders by status">
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            className="chip tnum"
            data-on={current === s}
            aria-pressed={current === s}
            onClick={() => setParam("status", s === "all" ? null : s)}
          >
            {statusLabel(s)} ({count(s)})
          </button>
        ))}
      </nav>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load orders
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>
            Retry
          </button>
        </p>
      )}

      <div className="desk-orders mt-6 space-y-4" aria-busy={busy !== null}>
        {!error && displayed.length === 0 ? (
          <div className="panel rounded-2xl p-6">
            <p className="text-dim">{q ? "No orders match that search." : current === "all" ? "No orders yet." : `No ${statusLabel(current)} orders yet.`}</p>
            <p className="label-caps mt-2">
              {current === "pending_payment" && !q ? "buyers reaching checkout appear here with their payment screenshot" : "try a different filter or search"}
            </p>
          </div>
        ) : (
          displayed.map((o) => (
            <article key={o.id} className="panel rounded-2xl p-5 sm:p-6" style={{ contentVisibility: "auto" }} aria-busy={busy === o.id}>
              <header className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-4 gap-y-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="label-caps">Order</span>
                    <span className="font-display text-lg leading-none font-bold text-ink tnum">#{o.id}</span>
                    <span className="chip" data-on={o.status === "paid"}>{statusLabel(o.status)}</span>
                  </div>
                  <div className="mt-2 text-[13.5px] text-dim">
                    {o.user.name && <span className="text-ink">{o.user.name}</span>}
                    {o.user.name && <span aria-hidden> · </span>}
                    <span className="break-all">{o.user.email}</span>
                  </div>
                  <div className="mt-0.5 text-[13px] text-dim tnum">{formatDate(o.createdAt)}</div>
                </div>
                <div className="text-end">
                  <div className="font-display text-xl font-bold price-display text-ink">{formatPrice(o.totalPrice)}</div>
                  {o.paymentReference && (
                    <div className="mt-1 text-[12.5px] text-dim tnum">Ref: {o.paymentReference}</div>
                  )}
                </div>
              </header>

              <details className="mt-4">
                <summary className="label-caps cursor-pointer">
                  {o.items.length} item{o.items.length === 1 ? "" : "s"} — show contents
                </summary>
                <div className="mt-3 space-y-2">
                  {o.items.map((it) => (
                    <div key={it.id} className="flex items-baseline justify-between">
                      <div className="text-ink">{it.title}</div>
                      <div className="tnum text-dim">{formatPrice(it.price)}</div>
                    </div>
                  ))}
                </div>
              </details>

              {o.screenshotUrl && (
                <details className="mt-4">
                  <summary className="label-caps cursor-pointer">View payment screenshot</summary>
                  <img
                    src={o.screenshotUrl}
                    alt={`Payment screenshot — order #${o.id}`}
                    className="mt-4 max-w-full rounded-lg border border-hairline"
                    loading="lazy"
                  />
                </details>
              )}

              {rowError?.id === o.id && (
                <p className="mt-4 text-[13px] text-danger" role="alert">{rowError.message}</p>
              )}

              <footer className="mt-5 flex flex-wrap items-center gap-2 border-t border-hairline pt-4">
                {o.status === "pending_payment" && (
                  <>
                    <button className="btn btn-primary" disabled={busy === o.id} data-busy={busy === o.id || undefined} onClick={() => void approve(o.id)}>Approve</button>
                    <button className="btn btn-ghost" disabled={busy === o.id} data-busy={busy === o.id || undefined} onClick={() => reject(o.id)}>Reject</button>
                  </>
                )}
                {o.status === "paid" && (
                  <button className="btn btn-ghost" disabled={busy === o.id} data-busy={busy === o.id || undefined} onClick={() => revoke(o.id)}>Revoke (kills downloads)</button>
                )}
                <Link to={`/admin/orders/${o.id}`} className="btn btn-ghost ms-auto">Details</Link>
              </footer>
            </article>
          ))
        )}
      </div>

      {total > PAGE && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <span className="label-caps tnum">
            orders {page * PAGE + 1}–{page * PAGE + orders.length} of {total}
          </span>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn btn-ghost"
              disabled={page === 0}
              onClick={() => setParam("page", String(page - 1))}
            >
              previous
            </button>
            <button
              type="button"
              className="btn btn-ghost"
              disabled={page + 1 >= pageCount}
              onClick={() => setParam("page", String(page + 1))}
            >
              next
            </button>
          </div>
        </div>
      )}
    </>
  );
}
