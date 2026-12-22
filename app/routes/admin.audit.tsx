import type { Route } from "./+types/admin.audit";
import { useLoaderData, useRevalidator, useSearchParams } from "react-router";
import { adminAudit, type AdminAuditRow } from "../lib/admin-api";
import { formatDate } from "../data/products";

const PAGE = 50;

export async function clientLoader({ request }: Route.ClientLoaderArgs) {
  const params = new URL(request.url).searchParams;
  const page = Math.max(0, Math.trunc(Number(params.get("page") ?? 0)) || 0);
  try {
    const rows = await adminAudit({ limit: PAGE, offset: page * PAGE });
    return { rows: rows.rows, total: rows.total, page, error: false } as const;
  } catch {
    return { rows: [] as AdminAuditRow[], total: 0, page, error: true } as const;
  }
}

export function meta({}: Route.MetaArgs) {
  return [{ title: "Admin — Audit" }, { name: "robots", content: "noindex, nofollow" }];
}

function short(value: string | null, max = 48): string {
  if (!value) return "—";
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

export default function AdminAudit() {
  const { rows, total, page, error } = useLoaderData<typeof clientLoader>();
  const revalidator = useRevalidator();
  const [, setSearchParams] = useSearchParams();
  const pageCount = Math.max(1, Math.ceil(total / PAGE));

  return (
    <>
      <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">Audit</h1>
      <p className="mt-1 text-[13.5px] text-dim">Append-only record of auth, licensing, and desk actions.</p>

      {error && (
        <p className="mt-6 flex flex-wrap items-center gap-3 text-danger">
          Failed to load the audit log
          <button type="button" className="btn btn-ghost" onClick={() => revalidator.revalidate()}>Retry</button>
        </p>
      )}

      <div className="panel mt-6 overflow-x-auto rounded-2xl">
        <table className="w-full min-w-[52rem] text-start text-[13px]">
          <thead className="border-b border-hairline text-dim">
            <tr>
              {["when", "actor", "role", "action", "target", "ip"].map((h) => (
                <th key={h} className="px-4 py-3 text-start font-chrome text-[11.5px] font-bold tracking-[0.08em] uppercase">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <tr><td colSpan={6} className="px-4 py-8 text-dim">No audit rows yet.</td></tr>
            ) : (
              rows.map((row) => (
                <tr key={row.id} className="border-b border-hairline last:border-0">
                  <td className="px-4 py-3 whitespace-nowrap text-dim tnum">{formatDate(row.createdAt)}</td>
                  <td className="px-4 py-3"><span className="text-ink">{row.actorEmail ?? row.actorId ?? "system"}</span></td>
                  <td className="px-4 py-3 text-dim">{row.actorRole}</td>
                  <td className="px-4 py-3"><span className="chip">{row.action}</span></td>
                  <td className="px-4 py-3 text-dim">
                    <span className="block">{row.targetType ?? "—"}</span>
                    <span className="block font-chrome text-[11.5px] text-faint">{short(row.targetId)}</span>
                  </td>
                  <td className="px-4 py-3 text-dim tnum">{row.ipAddress ?? "—"}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {total > PAGE && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <span className="label-caps tnum">rows {page * PAGE + 1}–{page * PAGE + rows.length} of {total}</span>
          <div className="flex gap-2">
            <button type="button" className="btn btn-ghost" disabled={page === 0} onClick={() => setSearchParams({ page: String(page - 1) }, { replace: true })}>previous</button>
            <button type="button" className="btn btn-ghost" disabled={page + 1 >= pageCount} onClick={() => setSearchParams({ page: String(page + 1) }, { replace: true })}>next</button>
          </div>
        </div>
      )}
    </>
  );
}
