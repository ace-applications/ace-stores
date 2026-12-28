import { createAuthClient } from "better-auth/react";
import type { Pack } from "../data/products";
import { ApiError } from "./errors";

export const API_BASE = import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8787";

/** Preview playback source: a stored `previews/<key>` plays through the
 *  backend's redirect route (the bucket itself stays private); anything else
 *  is a legacy external link and is used verbatim. */
export function previewSrc(previewFile?: string | null): string | null {
  if (!previewFile) return null;
  return previewFile.startsWith("previews/")
    ? `${API_BASE}/media/preview?key=${encodeURIComponent(previewFile)}`
    : previewFile;
}

/** Server-side transport override. A Worker cannot fetch another *.workers.dev
 *  hostname (routing returns 404), so the SSR worker routes API calls through a
 *  service binding instead. Set once by workers/app.ts; the browser path never
 *  sets it and keeps using plain fetch. */
let ssrFetch: typeof fetch | null = null;
export function setSsrFetch(fetchImpl: typeof fetch): void {
  ssrFetch = fetchImpl;
}

export const authClient = createAuthClient({ baseURL: API_BASE });

/** mirrors ProductShape in docs/frontend-handoff.md (backend contract) */
export interface ProductShape {
  id: number;
  title: string;
  description: string | null;
  price: number; // whole EGP
  previewUrl: string | null;
  published: boolean; // drafts are hidden from the storefront
  appId: string | null; // set => license product (hidden from /products)
  grantsTier: "free" | "pro" | null;
  thumbnailUrl: string | null; // presigned — EXPIRES, refetched per load
  updatedAt?: string; // ISO; sitemap lastmod. Optional: older backends omit it
  files: { id: number; name: string; sizeBytes: number | null }[];
  tags: { id: number; name: string }[];
}

/** mirrors AppShape in docs/frontend-handoff.md — public /apps read */
export interface AppShape {
  appId: string;
  name: string;
  description: string | null;
  freeFeatures: string[];
  proFeatures: string[];
  thumbnailUrl: string | null; // presigned — EXPIRES, refetched per load
  tags: { id: number; name: string }[]; // Apps section only
  tiers: ProductShape[]; // published Free/Pro license products
}

/** mirrors OrderShape in docs/frontend-handoff.md */
export interface OrderItemShape {
  id: number;
  orderId: number;
  productId: number;
  title: string;
  price: number;
}

export interface OrderShape {
  id: number;
  userId?: string;
  status: "pending_payment" | "paid" | "rejected" | "expired" | "revoked";
  totalPrice: number;
  paymentReference: string | null;
  screenshotKey: string | null;
  createdAt: string;
  updatedAt?: string;
  items: OrderItemShape[];
}

/**
 * Every backend call goes through here.
 *
 * Pass the loader's `request` when running server-side: a server `fetch` has
 * no cookie jar, so without the incoming Cookie header the call is anonymous.
 * Client-side calls omit it and rely on `credentials: "include"`.
 */
async function request(path: string, init?: RequestInit, req?: Request): Promise<Response> {
  const cookie = req?.headers.get("cookie");
  const method = (init?.method ?? "GET").toUpperCase();
  const supplied = (init?.headers ?? {}) as Record<string, string>;
  const hasContentType = Object.keys(supplied).some((k) => k.toLowerCase() === "content-type");
  const res = await (ssrFetch ?? fetch)(`${API_BASE}${path}`, {
    ...init,
    credentials: "include",
    headers: {
      Accept: "application/json",
      // Writes are JSON-only server-side (CSRF guard); every caller inherits it.
      ...(method !== "GET" && method !== "HEAD" && !hasContentType
        ? { "Content-Type": "application/json" }
        : {}),
      ...supplied,
      ...(cookie ? { Cookie: cookie } : {}),
    },
  });
  if (!res.ok) {
    let serverMessage: string | undefined;
    try {
      const body = (await res.json()) as { error?: unknown };
      // zod failures answer { error: { name: "ZodError", ... } } — not a sentence;
      // /v1/* answers { error: { code, message } } — message is prose
      if (typeof body?.error === "string") serverMessage = body.error;
      else if (
        body?.error &&
        typeof body.error === "object" &&
        typeof (body.error as { message?: unknown }).message === "string"
      ) {
        serverMessage = (body.error as { message: string }).message;
      }
    } catch {
      /* non-JSON body — status alone is enough */
    }
    throw new ApiError(res.status, path, serverMessage);
  }
  return res;
}

export async function api<T>(path: string, init?: RequestInit, req?: Request): Promise<T> {
  return (await request(path, init, req)).json() as Promise<T>;
}

/** A paged list route: the rows plus the size of the unpaged set, which is
 *  what the caller needs to know whether a "next" page exists. */
export interface Page<T> {
  rows: T[];
  total: number;
}

export async function apiPage<T>(path: string, req?: Request): Promise<Page<T>> {
  const res = await request(path, undefined, req);
  return { rows: (await res.json()) as T[], total: Number(res.headers.get("x-total-count") ?? 0) };
}

/* ——— buyer endpoints (session cookie sent via credentials) ——— */

/** One page of the buyer's orders plus the total; the shelf pages, so the
 *  library never downloads a customer's entire history. */
export function myOrdersPage(offset: number, limit: number, req?: Request): Promise<Page<OrderShape>> {
  return apiPage<OrderShape>(`/orders/me?limit=${limit}&offset=${offset}`, req);
}

/** Product ids the buyer owns — kept separate from the paged list so a pack
 *  bought on page 3 still reads as owned. */
export async function ownedProductIds(req?: Request): Promise<number[]> {
  const { productIds } = await api<{ productIds: number[] }>("/orders/me/owned", undefined, req);
  return productIds;
}

export function createOrder(body: {
  items: { productId: number }[];
  paymentReference?: string;
  screenshotKey?: string;
}): Promise<OrderShape> {
  return api<OrderShape>("/orders", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function presignScreenshot(contentType: string) {
  return api<{ key: string; uploadUrl: string; contentType: string }>("/orders/presign-screenshot", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ contentType }),
  });
}

/** buyer gets a fresh presigned URL per file — expires in 300s */
export function orderDownloadUrl(fileId: number) {
  return api<{ url: string; expiresIn: number; fileName: string }>(`/files/${fileId}/download`);
}

export interface AppSettings {
  payment_instructions?: string;
  support_email?: string;
  announcement?: string;
  order_expiry_days?: string;
  policies_terms?: string;
  policies_privacy?: string;
  policies_refund?: string;
  store_hidden?: string;
  featured_product?: string;
  storefront_tags?: string;
  app_storefront_tags?: string;
  storefront_hidden_tabs?: string;
}

export function settings(req?: Request): Promise<AppSettings> {
  return api<AppSettings>("/settings", undefined, req);
}

/** Announcements change rarely; browsers keep a copy for a minute so the
 *  header strip doesn't refetch per navigation. SSR-safe: pass the request. */
let settingsCache: { at: number; promise: Promise<AppSettings> } | null = null;

export function settingsCached(req?: Request): Promise<AppSettings> {
  if (!settingsCache || Date.now() - settingsCache.at > 60_000) {
    settingsCache = {
      at: Date.now(),
      promise: settings(req).catch((err) => {
        settingsCache = null; // a failure must not poison the next attempt
        throw err;
      }),
    };
  }
  return settingsCache.promise;
}

/* ——— adapter: ProductShape → Pack ——————————————————————
 * Every visual component consumes the Pack shape (family, formats,
 * contents…), so real products get adapted once, here.
 */

function slugify(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Real file extension, or undefined — "readme" and "pack v1.2" are not
 *  formats, and a 1-character or non-letter tail is a version number, not one. */
function extOf(name: string): string | undefined {
  if (!name.includes(".")) return undefined;
  const ext = name.split(".").pop();
  return ext && /^[a-z][a-z0-9]{1,7}$/i.test(ext) ? ext.toUpperCase() : undefined;
}

function formatSize(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${bytes} B`;
}

export function productToPack(p: ProductShape, taken: Set<string>): Pack {
  const tagNames = p.tags.map((t) => t.name);
  // Prefer a descriptive tag, but drop one that just restates the title —
  // "Transitions · Transitions" says nothing twice over.
  const titleWords = new Set(p.title.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean));
  const sub =
    tagNames.find(
      (n) =>
        !["video", "audio"].includes(n.toLowerCase()) &&
        ![...titleWords].some((w) => n.toLowerCase().includes(w)),
    ) ?? "Packs";
  let slug = slugify(p.title) || `product-${p.id}`;
  if (taken.has(slug)) slug = `${slug}-${p.id}`; // title collision
  taken.add(slug);
  const formats = [
    ...new Set(
      p.files.flatMap((f) => {
        const ext = extOf(f.name);
        return ext ? [ext] : [];
      }),
    ),
  ];
  // No files means no size to claim — "0 B" reads like a real, empty download.
  const totalBytes = p.files.reduce((s, f) => s + (f.sizeBytes ?? 0), 0);
  return {
    id: String(p.id),
    productId: p.id,
    slug,
    name: p.title,
    sub,
    blurb: p.description ?? p.title,
    formats,
    // what the pack actually contains: its deliverable files
    contents: p.files.map((f) => ({
      label: extOf(f.name) ?? "FILE",
      note: f.name,
    })),
    size: totalBytes > 0 ? formatSize(totalBytes) : "",
    price: p.price,
    imageUrl: p.thumbnailUrl ?? undefined,
    updatedAt: p.updatedAt,
    preview: previewSrc(p.previewUrl) ?? undefined,
    files: p.files.map((f) => ({ id: f.id, name: f.name })),
    tags: p.tags,
    appId: p.appId ?? undefined,
    grantsTier: p.grantsTier ?? undefined,
  };
}

/** Public apps list: active apps with their published Free/Pro products. */
export function fetchApps(req?: Request): Promise<AppShape[]> {
  return api<AppShape[]>("/apps", undefined, req);
}

export function fetchApp(appId: string, req?: Request): Promise<AppShape> {
  return api<AppShape>(`/apps/${encodeURIComponent(appId)}`, undefined, req);
}

/** Assets + every app tier product, adapted to Pack. Cart, checkout and the
 *  library resolve both catalogs through this one read. */
export async function fetchShopPacks(): Promise<Pack[]> {
  const [assets, apps] = await Promise.all([fetchCatalog(), fetchApps()]);
  const taken = new Set(assets.map((p) => p.slug));
  return [...assets, ...apps.flatMap((app) => app.tiers.map((p) => productToPack(p, taken)))];
}

/** The whole catalog, unpaged. Surfaces that need every pack — slug routing,
 *  the sitemap, cart pricing, the featured slot — use this; the catalog grid
 *  uses `fetchCatalogPage` so it can grow past one page.
 *  Deliberately uncached: a product sent back to draft in the desk has to leave
 *  the storefront on the next request, and thumbnails are presigned per load. */
export function fetchCatalog(): Promise<Pack[]> {
  return api<ProductShape[]>("/products").then((products) => {
    const taken = new Set<string>();
    return products.map((p) => productToPack(p, taken));
  });
}

export interface CatalogQuery {
  tag?: number;
  format?: string;
  sort?: "new" | "price-asc" | "price-desc";
  offset?: number;
  limit?: number;
}

/** One page of the catalog, filtered and sorted by the service. */
export async function fetchCatalogPage(q: CatalogQuery): Promise<Page<Pack>> {
  const params = new URLSearchParams();
  if (q.tag) params.set("tag", String(q.tag));
  if (q.format) params.set("format", q.format);
  if (q.sort && q.sort !== "new") params.set("sort", q.sort);
  if (q.limit) params.set("limit", String(q.limit));
  if (q.offset) params.set("offset", String(q.offset));
  const { rows, total } = await apiPage<ProductShape>(`/products?${params.toString()}`);
  const taken = new Set<string>();
  return { rows: rows.map((p) => productToPack(p, taken)), total };
}

export interface CatalogFacets {
  total: number;
  formats: { value: string; count: number }[];
  tags: { id: number; name: string; count: number }[];
}

export interface TagShape {
  id: number;
  name: string;
  productCount?: number;
}

/** Public tag list — id/name and usage counts, used by the storefront tag chips. */
export function fetchTags(req?: Request): Promise<TagShape[]> {
  return api<TagShape[]>("/tags", undefined, req);
}

/** Filter chip sources and their counts — the catalog page must not download
 *  every product just to know which formats exist. */
export function fetchCatalogFacets(): Promise<CatalogFacets> {
  return api<CatalogFacets>("/products/facets");
}

/* ——— account views of desktop devices and licenses ————————— */

export interface AccountDevice {
  id: string;
  deviceId: string;
  deviceName: string;
  platform: string;
  osVersion: string | null;
  status: "active" | "deactivated" | "revoked";
  createdAt: string;
  lastSeenAt: string;
}

export interface AccountLicense {
  id: string;
  appId: string;
  productName: string | null;
  plan: "free" | "pro";
  status: "active" | "revoked";
  startsAt: string;
  expiresAt: string | null;
  features: string[];
  maxDevices: number;
  offlineGraceHours: number;
}

export function accountDevices(): Promise<{ devices: AccountDevice[] }> {
  return api<{ devices: AccountDevice[] }>("/account/devices");
}

export function accountDeactivateDevice(id: string): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/account/devices/${encodeURIComponent(id)}/deactivate`, { method: "POST" });
}

export function accountLicenses(): Promise<{ licenses: AccountLicense[] }> {
  return api<{ licenses: AccountLicense[] }>("/account/licenses");
}

/* ——— desktop app authorization (/v1/auth) ————————————————— */

export interface DesktopAuthorizeQuery {
  client_id: string;
  redirect_uri: string;
  response_type: string;
  code_challenge: string;
  code_challenge_method: string;
  state: string;
  nonce?: string;
}

export interface DesktopCodeResponse {
  code: string | null;
  state: string;
  redirectUri: string;
  nonce?: string | null;
}

/** GET /v1/auth/authorize with the buyer's store cookie: silent SSO when signed
 *  in, `{ code: null }` when the page must ask for credentials. */
export function desktopAuthorize(
  q: DesktopAuthorizeQuery,
  req?: Request,
): Promise<DesktopCodeResponse> {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(q)) if (value) params.set(key, value);
  return api<DesktopCodeResponse>(`/v1/auth/authorize?${params.toString()}`, undefined, req);
}

/** POST /v1/auth/login from the /authorize page — returns the one-time code. */
export function desktopLogin(body: {
  email: string;
  password: string;
  clientId: string;
  redirectUri: string;
  codeChallenge: string;
  codeChallengeMethod: "S256";
  state: string;
  nonce?: string;
}): Promise<DesktopCodeResponse> {
  return api<DesktopCodeResponse>("/v1/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}