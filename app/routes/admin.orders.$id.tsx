import type { Route } from "./+types/admin.orders.$id";
import { useState } from "react";
import { Link, useLoaderData, useRevalidator } from "react-router";
import { formatDate, formatPrice } from "../data/products";
import { adminApproveOrder, adminOrder, adminRejectOrder, adminRevokeOrder } from "../lib/admin-api";
import { friendlyError } from "../lib/errors";
import { useConfirm, useToast } from "../components/admin-ux";

export async function clientLoader({ params }: Route.ClientLoaderArgs) {
  const id = Number(params.id);
  if (!Number.isInteger(id) || id <= 0) return { order: null, error: false } as const;
  try {
    return { order: await adminOrder(id), error: false } as const;
  } catch {
    return { order: null, error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Order" }, { name: "robots", content: "noindex, nofollow" }];
}

export function HydrateFallback() {
  return (
    <>
      <div className="skeleton h-6 w-40" />
      <div className="mt-6 panel rounded-2xl p-6">
        <div className="flex justify-between gap-4">
          <div className="space-y-2">
            <div className="skeleton h-5 w-40" />
            <div className="skeleton h-4 w-56" />
          </div>
          <div className="skeleton h-8 w-24" />
        </div>
        <div className="mt-6 space-y-3">
          {[0, 1].map((i) => (
            <div key={i} className="skeleton h-5 w-full" />
          ))}
        </div>
      </div>
    </>
  );
}

export default function AdminOrderDetail() {
  const { order, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();
  const { show, toast } = useToast();
  const [swipe, setSwipe] = useState<string | null>(null);

  if (error || !order) {
    return (
      <div>
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Order not found</h1>
        <p className="mt-4 flex flex-wrap items-center gap-3 text-dim">
          {error ? "It failed to load" : "No order with that id"}.
          <Link to="/admin/orders" className="btn btn-ghost">Back to orders</Link>
          {error && (
            <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
          )}
        </p>
      </div>
    );
  }

  /** every mutation: run, swipe the card optimistically, then refresh */
  async function run(target: string, fn: () => Promise<unknown>, done?: string) {
    setBusy(true);
    setActionError(null);
    // INP budget (web.dev): the click is the interaction, not the round trip.
    // The card shows its target immediately; revalidation swaps the server
    // value in within the same render so the flash never lands. The overlay is
    // single-shot and cleared once the loader's value matches the target.
    setSwipe(target);
    try {
      await fn();
      if (done) show(done);
      revalidator.revalidate();
    } catch (e) {
      setActionError(friendlyError(e, "That didn't save. Try again."));
      setSwipe(null);
    } finally {
      setBusy(false);
    }
  }

  const displayedStatus = swipe && swipe !== order.status ? swipe : order.status;
  const displayedLabel = displayedStatus.replace(/_/g, " ");

  return (
    <>
      {toast}
      {dialog}
      <Link to="/admin/orders" className="mb-3 inline-flex items-center gap-1 font-chrome text-[12.5px] font-bold tracking-[0.08em] text-dim uppercase transition-colors hover:text-ink">
        <svg aria-hidden width="14" height="14" viewBox="0 0 16 16">
          <path d="M10 3.5 5.5 8 10 12.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        Orders
      </Link>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Order #{order.id}</h1>
        <span className="chip" data-on={displayedStatus === "paid"}>{displayedLabel}</span>
      </div>
      <p className="mt-2 text-[13.5px] text-dim">
        {formatDate(order.createdAt)}
      </p>

      <div className="mt-6 flex flex-col gap-6 lg:grid lg:grid-cols-[1.2fr_0.8fr]">
        <section className="order-2 panel rounded-2xl p-6 lg:order-1">
          <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Items</h2>
          <div className="mt-4 space-y-3">
            {order.items.map((it) => (
              <div key={it.id} className="flex items-baseline justify-between gap-3">
                <Link to={`/admin/products/${it.productId}`} className="text-ink underline decoration-hairline">
                  {it.title}
                </Link>
                <span className="tnum text-dim">{formatPrice(it.price)}</span>
              </div>
            ))}
          </div>
          <div className="mt-5 flex items-baseline justify-between border-t border-hairline pt-4">
            <span className="label-caps">Total</span>
            <span className="font-display text-2xl font-bold price-display text-ink tnum">{formatPrice(order.totalPrice)}</span>
          </div>
          <dl className="mt-6 space-y-2 text-[13.5px]">
            <div className="flex justify-between gap-3">
              <dt className="label-caps">Buyer</dt>
              <dd className="break-all text-end text-ink">{order.user.name ? `${order.user.name} · ` : ""}{order.user.email}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="label-caps">Payment ref</dt>
              <dd className="tnum text-ink">{order.paymentReference ?? "—"}</dd>
            </div>
            <div className="flex justify-between gap-3">
              <dt className="label-caps">Last update</dt>
              <dd className="tnum text-ink">{formatDate(order.updatedAt ?? order.createdAt)}</dd>
            </div>
          </dl>
        </section>

        <div className="order-1 space-y-6 lg:order-2">
          <section className="panel rounded-2xl p-6">
            <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Action</h2>
            <div className="mt-4 flex flex-wrap gap-2">
              {displayedStatus === "pending_payment" && (
                <>
                  <button className="btn btn-primary" disabled={busy} data-busy={busy || undefined} onClick={() => ask({ title: `Approve payment for order #${order.id}?`, body: "Check the transfer landed first. Approving unlocks the buyer's downloads and grants any licenses this order carries — undoing it means revoking.", confirmLabel: "Approve", action: () => void run("paid", () => adminApproveOrder(order.id), "Approved") })}>Approve</button>
                  <button className="btn btn-ghost" disabled={busy} data-busy={busy || undefined} onClick={() => ask({ title: `Reject order #${order.id}?`, confirmLabel: "Reject", danger: true, action: () => void run("rejected", async () => { await adminRejectOrder(order.id); }, "Rejected") })}>Reject</button>
                </>
              )}
              {displayedStatus === "paid" && (
                <button className="btn btn-ghost" disabled={busy} data-busy={busy || undefined} onClick={() => ask({ title: `Revoke order #${order.id}?`, body: "This kills downloads for the buyer.", confirmLabel: "Revoke", danger: true, action: () => void run("revoked", async () => { await adminRevokeOrder(order.id); }, "Revoked") })}>Revoke (kills downloads)</button>
              )}
              {["rejected", "expired", "revoked"].includes(displayedStatus) && (
                <p className="text-dim">This order is closed — no further actions apply.</p>
              )}
            </div>
            {actionError && (
              <p className="mt-4 text-[13px] text-danger" role="alert">{actionError}</p>
            )}
          </section>
          {order.screenshotUrl && (
            <section className="panel rounded-2xl p-6">
              <h2 className="font-display text-xl font-bold tracking-[-0.01em] text-ink uppercase">Payment screenshot</h2>
              <img
                src={order.screenshotUrl}
                alt={`Payment screenshot — order #${order.id}`}
                className="mt-4 max-h-[28rem] w-full rounded-lg border border-hairline object-contain"
              />
            </section>
          )}
        </div>
      </div>
    </>
  );
}
