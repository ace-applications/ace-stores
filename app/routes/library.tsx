import type { Route } from "./+types/library";
import { Link, useLoaderData } from "react-router";
import { useCallback, useEffect, useState } from "react";
import { formatDate, formatDay, formatPrice, ORDER_STATUS_LABEL } from "../data/products";
import { authClient, fetchCatalog } from "../lib/api";
import { ORDERS_PAGE, useStore } from "../lib/store";
import { OrderLine } from "../components/OrderLine";
import { RowsSkeleton } from "../components/Pending";
import { Shell } from "../components/Shell";

export async function loader() {
  return { packs: await fetchCatalog() };
}

export function meta({}: Route.MetaArgs) {
  // Private surface — nothing here belongs in an index.
  return [{ title: "Your library — ACE Stores" }, { name: "robots", content: "noindex, nofollow" }];
}

export default function Library() {
  const { packs } = useLoaderData<typeof loader>();
  const store = useStore();
  const { data: session, isPending: sessionPending } = authClient.useSession();
  const email = session?.user?.email ?? "";
  const userId = session?.user?.id;
  const { refreshOrders } = store;
  // "empty shelf" and "the shelf didn't load" are different facts; rendering the
  // first for the second told paying customers their purchases were gone.
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  // The shelf pages: a customer with a long history reads one page at a time.
  const [page, setPage] = useState(0);
  const [paging, setPaging] = useState(false);
  const offset = page * ORDERS_PAGE;
  const pageCount = Math.max(1, Math.ceil(store.orderTotal / ORDERS_PAGE));

  const load = useCallback(
    async (off: number) => {
      setPaging(off > 0);
      setStatus("loading");
      try {
        await refreshOrders(off);
        setStatus("ready");
      } catch {
        setStatus("error");
      } finally {
        setPaging(false);
      }
    },
    [refreshOrders],
  );

  // An admin approves orders on their own desk, so identity-keyed fetching
  // leaves this shelf stale. Re-read whenever the buyer arrives here. Keyed on
  // userId (an id, not the session object) so a session refetch alone does not
  // re-hit the backend.
  useEffect(() => {
    if (userId) void load(offset);
  }, [userId, offset, load]);

  if (sessionPending) {
    return (
      <Shell>
        <RowsSkeleton count={2} />
      </Shell>
    );
  }

  if (!session?.user) {
    return (
      <Shell>
        <div className="panel mx-auto max-w-xl rounded-2xl px-6 py-16 text-center">
          <h1 className="font-display text-3xl font-extrabold text-ink">Your library is gated.</h1>
          <p className="mx-auto mt-2 max-w-[46ch] text-[14px] text-dim">
            Sign in — every pack you buy lives here, downloadable any time from any machine.
          </p>
          <Link to="/sign-in?next=/library" className="btn btn-accent mt-8">
            sign in
          </Link>
        </div>
      </Shell>
    );
  }

  // a page change keeps the shelf on screen; only the first read blocks
  if (status === "loading" && store.orders.length === 0) {
    return (
      <Shell>
        <RowsSkeleton count={3} />
      </Shell>
    );
  }

  if (status === "error") {
    return (
      <Shell>
        <div className="panel mx-auto max-w-xl rounded-2xl px-6 py-16 text-center">
          <h1 className="font-display text-3xl font-extrabold text-ink">
            Your shelf didn&apos;t load.
          </h1>
          <p className="mx-auto mt-2 max-w-[46ch] text-[14px] text-dim">
            Your orders are safe — we just couldn&apos;t read them. Check your connection and try
            again.
          </p>
          <button type="button" className="btn btn-primary mt-8" onClick={() => void load(offset)}>
            try again
          </button>
        </div>
      </Shell>
    );
  }

  if (store.orders.length === 0) {
    // an empty page is not an empty shelf: orders can disappear (revoked) while
    // the reader sits past the end
    const pastEnd = store.orderTotal > 0 && page > 0;
    return (
      <Shell>
        <div className="panel mx-auto max-w-2xl rounded-2xl px-6 py-16 text-center">
          <svg viewBox="0 0 48 48" className="mx-auto w-12" aria-hidden>
            <path
              d="M10 36V16h6v-4h6v4h4v-4h6v4h6v20z"
              fill="none"
              stroke="var(--color-hairline)"
              strokeWidth="2"
              strokeLinejoin="round"
            />
            <circle cx="24" cy="26" r="3" fill="var(--color-accent)" />
          </svg>
          <h1 className="mt-6 font-display text-3xl font-extrabold text-ink">
            {pastEnd ? "This page is past the end." : "Your shelf is empty."}
          </h1>
          <p className="mx-auto mt-2 max-w-[46ch] text-[14px] text-dim">
            {pastEnd
              ? "Your orders are safe — the shelf just got shorter."
              : "Every pack you buy lives here — re-downloadable, any time, any machine."}
          </p>
          {pastEnd ? (
            <button type="button" className="btn btn-primary mt-8" onClick={() => setPage(0)}>
              back to the first page
            </button>
          ) : (
            <Link to="/catalog" className="btn btn-primary mt-8">
              shop the catalog
            </Link>
          )}
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h1 className="font-display text-4xl font-extrabold tracking-[-0.02em] text-ink uppercase">
          Your shelf
        </h1>
        <span className="label-caps tnum max-w-[16rem] truncate sm:max-w-none">{email}</span>
      </div>

      {store.orders.map((order) => (
        <section key={order.id} className="mt-8">
          <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-hairline pb-2">
            <h2 className="font-chrome text-sm font-bold tracking-[0.09em] text-accent-text uppercase">
              order {order.id} ·{" "}
              <span className="!text-dim">{ORDER_STATUS_LABEL[order.status] ?? order.status}</span>
            </h2>
            <span className="label-caps tnum">{formatDate(order.createdAt)}</span>
          </div>
          <ul>
            {order.items.map((it) => (
              <OrderLine
                key={it.id}
                item={it}
                order={order}
                pack={packs.find((p) => p.productId === it.productId)}
                email={email}
              />
            ))}
          </ul>
        </section>
      ))}

      <section className="mt-14" aria-busy={paging || undefined}>
        <h2 className="label-caps">order history</h2>
        <div className="mt-3 overflow-x-auto">
        <table className="w-full text-start text-[13.5px]">
          <caption className="sr-only">Order history</caption>
          <thead>
            <tr className="label-caps">
              <th scope="col" className="border-b border-hairline py-2 font-semibold">order</th>
              <th scope="col" className="border-b border-hairline py-2 font-semibold">date</th>
              <th scope="col" className="hidden border-b border-hairline py-2 font-semibold sm:table-cell">status</th>
              <th scope="col" className="border-b border-hairline py-2 text-end font-semibold">total</th>
            </tr>
          </thead>
          <tbody className="tnum text-dim">
            {store.orders.map((o) => (
              <tr key={o.id}>
                <td className="border-b border-hairline py-2.5 text-ink">{o.id}</td>
                <td className="border-b border-hairline py-2.5">{formatDay(o.createdAt)}</td>
                <td className="hidden border-b border-hairline py-2.5 sm:table-cell">
                    {ORDER_STATUS_LABEL[o.status] ?? o.status}
                  </td>
                <td className="border-b border-hairline py-2.5 text-end text-ink">{formatPrice(o.totalPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>

        {pageCount > 1 && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
            <span className="label-caps tnum">
              page {page + 1} of {pageCount}
            </span>
            <div className="flex gap-2">
              <button
                type="button"
                className="btn btn-ghost"
                disabled={page === 0 || paging}
                onClick={() => setPage((p) => Math.max(0, p - 1))}
              >
                previous
              </button>
              <button
                type="button"
                className="btn btn-ghost"
                disabled={page + 1 >= pageCount || paging}
                onClick={() => setPage((p) => Math.min(pageCount - 1, p + 1))}
              >
                next
              </button>
            </div>
          </div>
        )}
      </section>
    </Shell>
  );
}
