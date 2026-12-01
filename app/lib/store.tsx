/**
 * Store state — the cart and the customer library.
 *
 * Cart persists in localStorage; orders are the server's truth, synced
 * from `GET /orders/me` whenever the session changes.
 */

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import type { ReactNode } from "react";
import { authClient, myOrdersPage, ownedProductIds, type OrderShape } from "./api";

/** Shelf page size — large enough to feel whole, small enough to stay one read. */
export const ORDERS_PAGE = 10;

interface StoreState {
  cart: string[];
  orders: OrderShape[];
  orderTotal: number;
}

interface StoreApi extends StoreState {
  addToCart: (id: string) => void;
  removeFromCart: (id: string) => void;
  clearCart: () => void;
  refreshOrders: (offset?: number) => Promise<{ orders: OrderShape[]; total: number }>;
  /** true when any PAID order owns this product */
  inLibrary: (productId: number) => boolean;
  hydrated: boolean;
}

const KEY = "ace-store-v1";
const EMPTY: StoreState = { cart: [], orders: [], orderTotal: 0 };

const StoreContext = createContext<StoreApi | null>(null);

function load(): StoreState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<StoreState>;
    return {
      cart: Array.isArray(parsed.cart) ? parsed.cart : [],
      orders: [],
      orderTotal: 0,
    };
  } catch {
    return EMPTY;
  }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  // localStorage is client-only, so the cart cannot be a lazy initializer —
  // SSR would render an empty cart and hydration would mismatch. The
  // `hydrated` flag is what lets callers distinguish "empty" from "not yet
  // read", which is why this is an effect and not useState(load).
  const [state, setState] = useState<StoreState>(EMPTY);
  const [hydrated, setHydrated] = useState(false);
  // Ownership is its own read: the shelf pages, but "do I own this pack?"
  // must answer for every pack, not just the page that happens to be loaded.
  const [owned, setOwned] = useState<Set<number>>(new Set());
  const { data: session } = authClient.useSession();

  useEffect(() => {
    setState(load());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      localStorage.setItem(KEY, JSON.stringify({ cart: state.cart }));
    } catch {
      /* storage unavailable — state stays in memory */
    }
  }, [state.cart, hydrated]);

  // Orders follow the session, and nothing else: an admin approves an order on
  // their own desk, so identity-keyed fetching alone leaves the buyer's shelf
  // stale forever. `refreshOrders()` is the only way to re-read, and the
  // library route calls it on entry.
  const userId = session?.user?.id;
  useEffect(() => {
    if (!userId) {
      setState((s) => ({ ...s, orders: [], orderTotal: 0 }));
      setOwned(new Set());
      return;
    }
    // the desk never renders the buyer's shelf — skip the fetch there; the
    // library route still refetches on entry, so leaving the desk stays correct
    if (window.location.pathname.startsWith("/admin")) return;
    let alive = true;
    Promise.all([myOrdersPage(0, ORDERS_PAGE), ownedProductIds()])
      .then(([page, ids]) => {
        if (!alive) return;
        setState((s) => ({ ...s, orders: page.rows, orderTotal: page.total }));
        setOwned(new Set(ids));
      })
      .catch(() => {
        if (!alive) return;
        setState((s) => ({ ...s, orders: [], orderTotal: 0 }));
      });
    return () => {
      alive = false;
    };
  }, [userId]);

  // Rethrows: callers that render a shelf must be able to tell "no orders" from
  // "couldn't read them", or a backend hiccup reads as an empty library.
  const refreshOrders = useCallback(async (offset = 0) => {
    const [page, ids] = await Promise.all([myOrdersPage(offset, ORDERS_PAGE), ownedProductIds()]);
    setState((s) => ({ ...s, orders: page.rows, orderTotal: page.total }));
    setOwned(new Set(ids));
    return { orders: page.rows, total: page.total };
  }, []);

  const api = useMemo<StoreApi>(() => {
    const addToCart = (id: string) =>
      setState((s) => (s.cart.includes(id) ? s : { ...s, cart: [...s.cart, id] }));
    const removeFromCart = (id: string) =>
      setState((s) => ({ ...s, cart: s.cart.filter((c) => c !== id) }));
    const clearCart = () => setState((s) => ({ ...s, cart: [] }));
    const inLibrary = (productId: number) => owned.has(productId);
    return { ...state, addToCart, removeFromCart, clearCart, refreshOrders, inLibrary, hydrated };
  }, [state, hydrated, refreshOrders, owned]);

  return <StoreContext.Provider value={api}>{children}</StoreContext.Provider>;
}

export function useStore(): StoreApi {
  const ctx = useContext(StoreContext);
  if (!ctx) throw new Error("useStore must be used inside StoreProvider");
  return ctx;
}