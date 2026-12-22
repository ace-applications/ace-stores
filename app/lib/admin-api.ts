import { api, apiPage, type OrderShape, type Page, type ProductShape } from "./api";

export interface AdminAppProduct {
  id: number;
  title: string;
  price: number;
  published: boolean;
  grantsTier: string | null;
}

/** mirrors AdminAppShape in backend docs/frontend-handoff.md */
export interface AdminApp {
  id: string;
  appId: string;
  name: string;
  description: string | null;
  freeFeatures: string[];
  proFeatures: string[];
  allowedRedirects: string[];
  status: "active" | "inactive";
  offlineGraceHours: number;
  thumbnailKey: string | null;
  thumbnailUrl: string | null;
  tags: { id: number; name: string }[];
  products: AdminAppProduct[];
}

export interface AdminAppBody {
  appId?: string;
  name?: string;
  description?: string | null;
  freeFeatures?: string[];
  proFeatures?: string[];
  allowedRedirects?: string[];
  thumbnailKey?: string | null;
  status?: "active" | "inactive";
  offlineGraceHours?: number;
}

/**
 * Admin desk endpoints. Every wrapper takes an optional `Request` and
 * forwards it so server-side loaders carry the session cookie — see `api()`.
 */
export interface AdminOrder extends OrderShape {
  user: { id: string; email: string; name: string };
  screenshotUrl: string | null;
}

export interface AdminOrderQuery {
  status?: string;
  q?: string;
  offset?: number;
  limit?: number;
}

/** One page of the queue; the desk's chips and totals come from `adminStats`. */
export function adminOrders(opts: AdminOrderQuery = {}, req?: Request): Promise<Page<AdminOrder>> {
  const params = new URLSearchParams();
  if (opts.status && opts.status !== "all") params.set("status", opts.status);
  if (opts.q) params.set("q", opts.q);
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.offset) params.set("offset", String(opts.offset));
  const qs = params.toString();
  return apiPage<AdminOrder>(`/admin/orders${qs ? `?${qs}` : ""}`, req);
}

export interface AdminStats {
  orders: {
    all: number;
    pending_payment: number;
    paid: number;
    rejected: number;
    expired: number;
    revoked: number;
    revenue: number;
  };
  products: { total: number; published: number; drafts: number; files: number };
}

/** Counters for the desk: computed in the database, so nothing here needs a
 *  list route to download a table. */
export function adminStats(req?: Request): Promise<AdminStats> {
  return api<AdminStats>("/admin/stats", undefined, req);
}

export function adminOrder(id: number, req?: Request): Promise<AdminOrder> {
  return api<AdminOrder>(`/admin/orders/${id}`, undefined, req);
}

export function adminApproveOrder(id: number, req?: Request): Promise<{ id: number; status: string }> {
  return api<{ id: number; status: string }>(`/admin/orders/${id}/approve`, { method: "POST" }, req);
}

export function adminRejectOrder(id: number, req?: Request): Promise<{ id: number; status: string }> {
  return api<{ id: number; status: string }>(`/admin/orders/${id}/reject`, { method: "POST" }, req);
}

export function adminRevokeOrder(id: number, req?: Request): Promise<{ id: number; status: string }> {
  return api<{ id: number; status: string }>(`/admin/orders/${id}/revoke`, { method: "POST" }, req);
}

export function adminCreateProduct(
  body: {
    title: string;
    price: number;
    description?: string | null;
    previewUrl?: string | null;
    thumbnailKey?: string | null;
    published?: boolean;
    appId?: string | null;
    grantsTier?: "free" | "pro" | null;
  },
  req?: Request,
): Promise<ProductShape> {
  return api<ProductShape>(
    "/admin/products",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminUpdateProduct(
  id: number,
  body: Partial<{
    title: string;
    price: number;
    description: string | null;
    previewUrl: string | null;
    thumbnailKey: string | null;
    published: boolean;
    appId: string | null;
    grantsTier: "free" | "pro" | null;
  }>,
  req?: Request,
): Promise<ProductShape> {
  return api<ProductShape>(
    `/admin/products/${id}`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminDeleteProduct(id: number, req?: Request): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/admin/products/${id}`, { method: "DELETE" }, req);
}

/** presigned R2 target; caller PUTs the bytes, then records the key */
export function adminPresign(
  body: { kind: "material" | "thumbnail" | "preview"; productId?: number; fileName?: string; contentType: string },
  req?: Request,
): Promise<{ key: string; uploadUrl: string; contentType: string }> {
  return api<{ key: string; uploadUrl: string; contentType: string }>(
    "/admin/presign",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminAddFile(
  productId: number,
  body: { name: string; storageKey: string; sizeBytes?: number },
  req?: Request,
): Promise<{ id: number; name: string; sizeBytes: number | null }> {
  return api<{ id: number; name: string; sizeBytes: number | null }>(
    `/admin/products/${productId}/files`,
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminDeleteFile(fileId: number, req?: Request): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/admin/files/${fileId}`, { method: "DELETE" }, req);
}

export interface AdminTag {
  id: number;
  name: string;
  /** how many assets carry this tag — the desk's usage column */
  productCount: number;
  /** how many apps carry this tag */
  appCount?: number;
}

/** Admin list page — includes drafts; the public /products filters them out. */
export function adminProductsPage(
  opts: { offset?: number; limit?: number; q?: string } = {},
  req?: Request,
): Promise<Page<ProductShape>> {
  const params = new URLSearchParams();
  params.set("limit", String(opts.limit ?? 20));
  if (opts.offset) params.set("offset", String(opts.offset));
  if (opts.q) params.set("q", opts.q);
  return apiPage<ProductShape>(`/admin/products?${params.toString()}`, req);
}

/** Single read for the editor: it used to download the whole product list. */
export function adminProduct(id: number, req?: Request): Promise<ProductShape> {
  return api<ProductShape>(`/admin/products/${id}`, undefined, req);
}

export function adminTags(req?: Request): Promise<AdminTag[]> {
  return api<AdminTag[]>("/tags", undefined, req);
}

export function adminCreateTag(body: { name: string }, req?: Request): Promise<AdminTag> {
  return api<AdminTag>(
    "/admin/tags",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminDeleteTag(id: number, req?: Request): Promise<{ ok: boolean }> {
  return api<{ ok: boolean }>(`/admin/tags/${id}`, { method: "DELETE" }, req);
}

export function adminRenameTag(id: number, name: string, req?: Request): Promise<AdminTag> {
  return api<AdminTag>(
    `/admin/tags/${id}`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name }) },
    req,
  );
}

export function adminSetProductTags(
  productId: number,
  tagIds: number[],
  req?: Request,
): Promise<{ productId: number; tagIds: number[] }> {
  return api<{ productId: number; tagIds: number[] }>(
    `/admin/products/${productId}/tags`,
    { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tagIds }) },
    req,
  );
}

/* ——— desktop apps (Apps section + licensing) ————————————————— */

export function adminApps(req?: Request): Promise<AdminApp[]> {
  return api<AdminApp[]>("/admin/desktop-apps", undefined, req);
}

export function adminApp(id: string, req?: Request): Promise<AdminApp> {
  return api<AdminApp>(`/admin/desktop-apps/${id}`, undefined, req);
}

export function adminCreateApp(body: AdminAppBody, req?: Request): Promise<AdminApp> {
  return api<AdminApp>(
    "/admin/desktop-apps",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminUpdateApp(id: string, body: AdminAppBody, req?: Request): Promise<AdminApp> {
  return api<AdminApp>(
    `/admin/desktop-apps/${id}`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminSetAppTags(
  appId: string,
  tagIds: number[],
  req?: Request,
): Promise<{ appId: string; tagIds: number[] }> {
  return api<{ appId: string; tagIds: number[] }>(
    `/admin/desktop-apps/${appId}/tags`,
    { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tagIds }) },
    req,
  );
}

/* ——— licensing desk: licenses, users, audit ————————————————— */

export interface AdminLicense {
  id: string;
  userId: string;
  plan: "free" | "pro";
  status: "active" | "revoked";
  startsAt: string;
  expiresAt: string | null;
  user?: { id: string; email: string; name: string } | null;
  app?: { id: string; appId: string; name: string } | null;
}

export function adminLicenses(
  opts: { limit?: number; offset?: number } = {},
  req?: Request,
): Promise<Page<AdminLicense>> {
  const params = new URLSearchParams();
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.offset) params.set("offset", String(opts.offset));
  const qs = params.toString();
  return apiPage<AdminLicense>(`/admin/licenses${qs ? `?${qs}` : ""}`, req);
}

export function adminAssignLicense(
  body: { email?: string; userId?: string; appId: string; plan: "free" | "pro" },
  req?: Request,
): Promise<{ license: AdminLicense | null; result: string }> {
  return api(
    "/admin/licenses",
    { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) },
    req,
  );
}

export function adminSetLicenseStatus(
  id: string,
  status: "active" | "revoked",
  req?: Request,
): Promise<AdminLicense> {
  return api<AdminLicense>(
    `/admin/licenses/${id}/status`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) },
    req,
  );
}

export interface AdminAuditRow {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  actorRole: string;
  action: string;
  targetType: string | null;
  targetId: string | null;
  metadata: string | null;
  ipAddress: string | null;
  createdAt: string;
}

export function adminAudit(
  opts: { limit?: number; offset?: number } = {},
  req?: Request,
): Promise<Page<AdminAuditRow>> {
  const params = new URLSearchParams();
  if (opts.limit) params.set("limit", String(opts.limit));
  if (opts.offset) params.set("offset", String(opts.offset));
  const qs = params.toString();
  return apiPage<AdminAuditRow>(`/admin/audit${qs ? `?${qs}` : ""}`, req);
}

export interface AdminUserRow {
  id: string;
  email: string;
  displayName: string;
  role: "customer" | "admin";
  status: "active" | "suspended";
  emailVerified: boolean;
  licenseCount: number;
  deviceCount: number;
  createdAt: string;
}

export function adminUsers(q = "", req?: Request): Promise<{ users: AdminUserRow[] }> {
  const qs = q ? `?q=${encodeURIComponent(q)}` : "";
  return api<{ users: AdminUserRow[] }>(`/v1/admin/users${qs}`, undefined, req);
}

export function adminSetUserStatus(
  id: string,
  status: "active" | "suspended",
  req?: Request,
): Promise<{ user: AdminUserRow }> {
  return api(
    `/v1/admin/users/${id}/status`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ status }) },
    req,
  );
}

export function adminSetUserRole(
  id: string,
  role: "customer" | "admin" | "super_admin",
  req?: Request,
): Promise<{ user: AdminUserRow }> {
  return api(
    `/v1/admin/users/${id}/role`,
    { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role }) },
    req,
  );
}

export function adminExport(req?: Request): Promise<unknown> {
  return api<unknown>("/admin/export", undefined, req);
}

export function adminSettings(req?: Request): Promise<Record<string, string>> {
  return api<Record<string, string>>("/admin/settings", undefined, req);
}

export function adminUpdateSettings(
  entries: Record<string, string>,
  req?: Request,
): Promise<Record<string, string>> {
  return api<Record<string, string>>(
    "/admin/settings",
    { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ entries }) },
    req,
  );
}