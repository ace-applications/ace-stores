import type { Route } from "./+types/account";
import { Link, useNavigate } from "react-router";
import { useEffect, useState } from "react";
import {
  accountDeactivateDevice,
  accountDevices,
  accountLicenses,
  api,
  authClient,
  settings,
  type AccountDevice,
  type AccountLicense,
  type AppSettings,
} from "../lib/api";
import { formatDate } from "../data/products";
import { friendlyError } from "../lib/errors";
import { useStore } from "../lib/store";
import { Shell } from "../components/Shell";
import { RowsSkeleton } from "../components/Pending";
import { useConfirm } from "../components/admin-ux";

export function meta({}: Route.MetaArgs) {
  // Private surface — nothing here belongs in an index.
  return [{ title: "Your account — ACE Stores" }, { name: "robots", content: "noindex, nofollow" }];
}

interface SessionRow {
  token: string;
  expiresAt: Date | string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

/** Shared re-run helper: busy tag per action, one error line, sessions refetched
 *  after every mutation so the device list can't lie. */
function useAct(refreshSessions: () => Promise<void>) {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function act(label: string, run: () => Promise<unknown>): Promise<boolean> {
    setBusy(label);
    setError(null);
    try {
      await run();
      await refreshSessions();
      return true;
    } catch (err) {
      setError(friendlyError(err, "That didn't go through. Try again in a moment."));
      return false;
    } finally {
      setBusy(null);
    }
  }
  return { busy, error, setError, act };
}

function ProfileSection({ user, supportEmail }: { user: { name: string; email: string }; supportEmail?: string }) {
  const [name, setName] = useState(() => user.name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    const next = name.trim();
    if (!next || next === user.name) return;
    setBusy(true);
    setError(null);
    try {
      await authClient.updateUser({ name: next });
    } catch (err) {
      setError(friendlyError(err, "We couldn't save your name. Try again in a moment."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section aria-labelledby="ac-profile" className="mt-8 panel rounded-2xl p-6">
      <h2 id="ac-profile" className="label-caps">profile</h2>
      <form className="mt-4" onSubmit={(e) => void save(e)}>
        <label className="block">
          <span className="mb-1.5 block text-[13px] text-dim">Name</span>
          <input
            className="field"
            value={name}
            maxLength={200}
            onChange={(e) => setName(e.target.value)}
            autoComplete="name"
          />
        </label>
        <p className="mt-2 text-[12.5px] text-dim">
          Email address: changes need a verification email, which we don't send yet — write{" "}
          {supportEmail ? (
            <a className="text-accent-text" href={`mailto:${supportEmail}`}>{supportEmail}</a>
          ) : (
            "us"
          )}{" "}
          and we'll move the account by hand.
        </p>
        {error && (
          <p className="mt-2 text-[13px] text-danger" role="alert">
            {error}
          </p>
        )}
        <button
          type="submit"
          className="btn btn-primary mt-4"
          disabled={busy || !name.trim() || name === user.name}
          data-busy={busy || undefined}
        >
          {busy ? "Saving…" : "Save"}
        </button>
      </form>
    </section>
  );
}

function SecuritySection({ sessions, currentToken, onAct, busy }: {
  sessions: SessionRow[] | null;
  currentToken?: string;
  onAct: (label: string, run: () => Promise<unknown>) => Promise<boolean>;
  busy: string | null;
}) {
  async function changePassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const data = new FormData(form);
    const currentPassword = String(data.get("current") ?? "");
    const newPassword = String(data.get("new") ?? "");
    const ok = await onAct("password", () =>
      authClient.changePassword({ currentPassword, newPassword, revokeOtherSessions: true }),
    );
    // keep what was typed on failure
    if (ok) form.reset();
  }

  return (
    <section aria-labelledby="ac-security" className="mt-6 panel rounded-2xl p-6">
      <h2 id="ac-security" className="label-caps">security</h2>
      <form className="mt-4" onSubmit={(e) => void changePassword(e)}>
        <label className="block">
          <span className="mb-1.5 block text-[13px] text-dim">Current password</span>
          <input className="field" name="current" type="password" required autoComplete="current-password" />
        </label>
        <label className="mt-3 block">
          <span className="mb-1.5 block text-[13px] text-dim">New password (8+ characters)</span>
          <input className="field" name="new" type="password" required minLength={8} autoComplete="new-password" />
        </label>
        <p className="mt-2 text-[12.5px] text-dim">
          Saving signs out every other device — they can sign back in.
        </p>
        <button type="submit" className="btn btn-primary mt-4" disabled={busy !== null} data-busy={busy === "password" || undefined}>
          {busy === "password" ? "Saving…" : "Change password"}
        </button>
      </form>

      <div className="mt-6 border-t border-hairline pt-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="label-caps">signed-in devices</h3>
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy !== null}
            data-busy={busy === "revoke" || undefined}
            onClick={() => onAct("revoke", () => authClient.revokeOtherSessions())}
          >
            {busy === "revoke" ? "Signing out…" : "sign out everywhere else"}
          </button>
        </div>
        {sessions && (
          <ul className="mt-3 text-[13px] text-dim" aria-label="Active sessions">
            {sessions.map((s) => (
              <li key={s.token} className="border-b border-hairline py-2">
                <span className="block truncate">{s.userAgent ?? "unknown device"}</span>
                <span className="tnum block text-[12px] text-faint">
                  {s.ipAddress ? `from ${s.ipAddress} · ` : ""}
                  {s.token === currentToken ? "this device" : "other device"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function DevicesSection({
  devices,
  onAct,
  busy,
}: {
  devices: AccountDevice[] | null;
  onAct: (label: string, run: () => Promise<unknown>) => Promise<boolean>;
  busy: string | null;
}) {
  return (
    <section aria-labelledby="ac-devices" className="mt-6 panel rounded-2xl p-6">
      <h2 id="ac-devices" className="label-caps">devices</h2>
      <p className="mt-3 max-w-[52ch] text-[13.5px] leading-relaxed text-dim">
        Machines signed in to an ACE desktop app. Deactivating frees a device slot for that app.
      </p>
      {devices === null ? (
        <p className="mt-4 text-[13px] text-dim" role="status">Loading devices…</p>
      ) : devices.length === 0 ? (
        <p className="mt-4 text-[13.5px] text-dim">No desktop devices yet.</p>
      ) : (
        <ul className="mt-4 space-y-3" aria-label="Registered devices">
          {devices.map((d) => (
            <li key={d.id} className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline pb-3 last:border-0 last:pb-0">
              <div className="min-w-0">
                <p className="truncate text-[14px] text-ink">{d.deviceName}</p>
                <p className="mt-0.5 text-[12.5px] text-dim">
                  {d.platform}{d.osVersion ? ` · ${d.osVersion}` : ""} · last seen {formatDate(d.lastSeenAt)}
                </p>
                <p className="mt-0.5 font-chrome text-[11.5px] tracking-[0.06em] text-faint uppercase">
                  {d.status}
                </p>
              </div>
              {d.status === "active" && (
                <button
                  type="button"
                  className="btn btn-ghost shrink-0"
                  disabled={busy !== null}
                  data-busy={busy === `device-${d.id}` || undefined}
                  onClick={() => void onAct(`device-${d.id}`, () => accountDeactivateDevice(d.id))}
                >
                  deactivate
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LicensesSection({ licenses }: { licenses: AccountLicense[] | null }) {
  return (
    <section aria-labelledby="ac-licenses" className="mt-6 panel rounded-2xl p-6">
      <h2 id="ac-licenses" className="label-caps">app licenses</h2>
      <p className="mt-3 max-w-[52ch] text-[13.5px] leading-relaxed text-dim">
        Free and Pro unlocks for ACE desktop apps. Buy or upgrade them from an app page.
      </p>
      {licenses === null ? (
        <p className="mt-4 text-[13px] text-dim" role="status">Loading licenses…</p>
      ) : licenses.length === 0 ? (
        <p className="mt-4 text-[13.5px] text-dim">No app licenses yet.</p>
      ) : (
        <ul className="mt-4 space-y-3" aria-label="App licenses">
          {licenses.map((l) => (
            <li key={l.id} className="border-b border-hairline pb-3 last:border-0 last:pb-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="text-[14px] text-ink">{l.productName ?? l.appId}</p>
                <span className="chip" data-on={l.plan === "pro"}>{l.plan}</span>
              </div>
              <p className="mt-0.5 text-[12.5px] text-dim">
                {l.status} · {l.maxDevices} device{l.maxDevices === 1 ? "" : "s"} · {l.features.length} feature{l.features.length === 1 ? "" : "s"}
              </p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function DataSection({ user, store, supportEmail, hasPolicies, onAct, busy, onDelete }: {
  user: { id: string; name: string; email: string };
  store: { orders: { id: number; status: string; totalPrice: number; createdAt: string; items: unknown[] }[]; refreshOrders: () => Promise<unknown> };
  supportEmail?: string;
  hasPolicies: boolean;
  onAct: (label: string, run: () => Promise<unknown>) => Promise<boolean>;
  busy: string | null;
  onDelete: () => void;
}) {
  const { orders } = store;
  return (
    <section aria-labelledby="ac-data" className="mt-6 panel rounded-2xl p-6">
      <h2 id="ac-data" className="label-caps">your data</h2>
      <p className="mt-3 max-w-[52ch] text-[13.5px] leading-relaxed text-dim">
        Everything we hold about you is your profile and your{" "}
        {orders.length === 1 ? "order" : "orders"} — download a copy any time, or delete the
        account outright.
      </p>
      <div className="mt-4 flex flex-wrap gap-3">
        <button
          type="button"
          className="btn btn-ghost"
          disabled={busy !== null}
          data-busy={busy === "export" || undefined}
          onClick={() =>
            onAct("export", async () => {
              await store.refreshOrders();
              const blob = new Blob(
                [JSON.stringify({ exportedAt: new Date().toISOString(), profile: user, orders }, null, 2)],
                { type: "application/json" },
              );
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "ace-stores-account.json";
              a.click();
              URL.revokeObjectURL(url);
            })
          }
        >
          {busy === "export" ? "Preparing…" : "download my data"}
        </button>
        <button
          type="button"
          className="btn btn-ghost text-danger"
          disabled={busy !== null}
          onClick={onDelete}
        >
          delete my account
        </button>
      </div>
      <p className="mt-3 text-[12.5px] text-dim">
        Deletion removes your sign-in immediately. If you've bought packs, the order records
        stay as accounting history — your name and email come off them.
      </p>
      <div className="mt-4 border-t border-hairline pt-4 text-[13.5px] text-dim">
        {supportEmail ? (
          <>Need a human? <a className="text-accent-text" href={`mailto:${supportEmail}`}>{supportEmail}</a>.</>
        ) : (
          <>Need a human? The support address isn't published yet.</>
        )}
        {hasPolicies && (
          <p className="mt-2">
            <Link to="/policies" className="text-accent-text">store policies</Link>
          </p>
        )}
      </div>
    </section>
  );
}

/** Client-side by construction: every row here reads or mutates the browser's
 *  auth cookie, so there is no loader to get the cookie jar wrong. Deletion is
 *  the backend's job (POST /account/delete) because the cascade rule — orders
 *  kept, identity dropped — is business logic, not auth plumbing. */
export default function Account() {
  const { data: session, isPending } = authClient.useSession();
  const user = session?.user;
  const navigate = useNavigate();
  const store = useStore();
  const [config, setConfig] = useState<AppSettings | null>(null);
  const [sessions, setSessions] = useState<SessionRow[] | null>(null);
  const [devices, setDevices] = useState<AccountDevice[] | null>(null);
  const [licenses, setLicenses] = useState<AccountLicense[] | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const { ask, dialog } = useConfirm();

  async function loadAccount() {
    const [sessionRes, deviceRes, licenseRes] = await Promise.all([
      authClient.listSessions(),
      accountDevices(),
      accountLicenses(),
    ]);
    return {
      sessions: sessionRes.data ?? [],
      devices: deviceRes.devices,
      licenses: licenseRes.licenses,
    };
  }

  function applyAccount(data: Awaited<ReturnType<typeof loadAccount>>) {
    setSessions(data.sessions);
    setDevices(data.devices);
    setLicenses(data.licenses);
  }

  async function refreshAccount() {
    applyAccount(await loadAccount());
  }

  useEffect(() => {
    if (!user) return;
    let alive = true;
    void settings()
      .then((s) => { if (alive) setConfig(s); })
      .catch(() => { if (alive) setConfig({}); });
    void loadAccount()
      .then((data) => {
        if (!alive) return;
        setSessions(data.sessions);
        setDevices(data.devices);
        setLicenses(data.licenses);
      })
      .catch(() => {
        // leave the sections in their loading state: the error line below reports it
      });
    return () => { alive = false; };
  }, [user]);

  const { busy, error, act } = useAct(refreshAccount);

  async function deleteAccount() {
    setDeleteError(null);
    try {
      await api<{ ok: boolean }>("/account/delete", { method: "POST" });
      await authClient.signOut();
      navigate("/");
    } catch (err) {
      setDeleteError(friendlyError(err, "Deletion didn't go through. Try again in a moment."));
    }
  }

  if (isPending) {
    return (
      <Shell>
        <RowsSkeleton count={2} />
      </Shell>
    );
  }

  if (!user) {
    return (
      <Shell>
        <div className="panel mx-auto max-w-xl rounded-2xl px-6 py-16 text-center">
          <h1 className="font-display text-3xl font-extrabold text-ink">Sign in first.</h1>
          <p className="mx-auto mt-2 max-w-[48ch] text-[14px] text-dim">
            Your profile, security settings, and data controls live behind the account.
          </p>
          <Link to="/sign-in?next=/account" className="btn btn-accent mt-8">
            sign in
          </Link>
        </div>
      </Shell>
    );
  }

  const supportEmail = config?.support_email;
  const hasPolicies = Boolean(config?.policies_terms || config?.policies_privacy || config?.policies_refund);

  return (
    <Shell>
      <div className="mx-auto max-w-2xl">
        <h1 className="font-display text-4xl font-extrabold tracking-[-0.02em] text-ink uppercase">
          Your account
        </h1>
        <p className="mt-2 text-[14.5px] text-dim">
          <span className="text-ink">{user.email}</span>
          {user.emailVerified ? "" : " · not verified"}
        </p>

        {(error ?? deleteError) && (
          <p className="mt-4 text-[13px] text-danger" role="alert">
            {error ?? deleteError}
          </p>
        )}
        {dialog}

        <ProfileSection user={user} supportEmail={supportEmail} />
        <SecuritySection
          sessions={sessions}
          currentToken={session?.session?.token}
          onAct={(label, run) => act(label, run)}
          busy={busy}
        />
        <DevicesSection devices={devices} onAct={(label, run) => act(label, run)} busy={busy} />
        <LicensesSection licenses={licenses} />
        <DataSection
          user={user}
          store={store}
          supportEmail={supportEmail}
          hasPolicies={hasPolicies}
          onAct={(label, run) => act(label, run)}
          busy={busy}
          onDelete={() =>
            ask({
              title: "Delete this account?",
              body: "Your sign-in goes away immediately and every device is signed out. Order history, if any, stays as accounting records with your identity removed from it. This cannot be undone.",
              confirmLabel: "Delete account",
              danger: true,
              action: () => void deleteAccount(),
            })
          }
        />
      </div>
    </Shell>
  );
}
