import type { Route } from "./+types/sign-in";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { authClient } from "../lib/api";
import { friendlyError } from "../lib/errors";

export function meta({}: Route.MetaArgs) {
  // Private surface — nothing here belongs in an index.
  return [{ title: "Sign in — ACE Stores" }, { name: "robots", content: "noindex, nofollow" }];
}

const GOOGLE_ENABLED = import.meta.env.VITE_ENABLE_GOOGLE_LOGIN === "true";

export default function SignIn() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  // only allow in-app paths — a crafted ?next=https://… must not redirect off-site
  const rawNext = searchParams.get("next") ?? "";
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";
  const { data: session } = authClient.useSession();
  const [mode, setMode] = useState<"in" | "up">(() =>
    searchParams.get("mode") === "up" ? "up" : "in",
  );
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res =
        mode === "in"
          ? await authClient.signIn.email({ email, password, rememberMe: true })
          : await authClient.signUp.email({ email, password, name });
      if (res.error) {
        setError(friendlyError(res.error, "That didn't work. Try again."));
        return;
      }
      navigate(next, { replace: true });
    } catch (err) {
      setError(friendlyError(err, "We couldn't sign you in. Try again."));
    } finally {
      setBusy(false);
    }
  }

  if (session?.user) {
    return (
      <div className="mx-auto max-w-md px-4 pt-16 pb-16 sm:px-6">
        <div className="panel-raised rounded-2xl p-8 text-center">
          <p className="label-caps">signed in</p>
          <p className="mt-3 font-display text-xl font-bold text-ink">{session.user.email}</p>
          <Link to="/" className="btn btn-ghost mt-6">
            back to the store
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-md px-4 pt-16 pb-16 sm:px-6">
      <div className="panel-raised rounded-2xl p-8">
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">
          {mode === "in" ? "Sign in" : "Create account"}
        </h1>
        <p className="mt-2 text-[13.5px] text-dim">
          {mode === "in"
            ? "Your library and orders live behind your account."
            : "One account for orders, downloads, and your shelf."}
        </p>

        <form onSubmit={submit} className="mt-6 space-y-4">
          {mode === "up" && (
            <label className="block">
              <span className="label-caps">name</span>
              <input
                className="field mt-1.5 w-full"
                value={name}
                maxLength={200}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                required
              />
            </label>
          )}
          <label className="block">
            <span className="label-caps">email</span>
            <input
              type="email"
              className="field mt-1.5 w-full"
              value={email}
              maxLength={200}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              required
            />
          </label>
          <div className="block">
            <label htmlFor="sign-in-password" className="label-caps">password</label>
            <div className="mt-1.5 flex gap-2">
              <input
                id="sign-in-password"
                type={showPassword ? "text" : "password"}
                className="field w-full"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "in" ? "current-password" : "new-password"}
                maxLength={200}
                minLength={8}
                required
              />
              <button
                type="button"
                className="btn btn-ghost shrink-0"
                aria-label={showPassword ? "Hide password" : "Show password"}
                aria-pressed={showPassword}
                onClick={() => setShowPassword((v) => !v)}
              >
                {showPassword ? "hide" : "show"}
              </button>
            </div>
            {mode === "up" ? (
              <span className="label-caps mt-1 block">8 characters minimum</span>
            ) : (
              <Link to="/forgot-password" className="label-caps mt-1 block text-accent-text hover:text-ink">
                forgot password?
              </Link>
            )}
          </div>

          {error && (
            <p className="text-[13px] text-danger" role="alert">
              {error}
            </p>
          )}

          <button type="submit" className="btn btn-accent w-full" disabled={busy} data-busy={busy || undefined}>
            {busy ? (mode === "in" ? "signing in…" : "creating account…") : mode === "in" ? "sign in" : "create account"}
          </button>
        </form>

        {GOOGLE_ENABLED && (
          <button
            type="button"
            className="btn btn-ghost mt-3 w-full"
            onClick={() => authClient.signIn.social({ provider: "google", callbackURL: next })}
          >
            continue with google
          </button>
        )}

        <div className="mt-6 flex items-center justify-between border-t border-hairline pt-5">
          <span className="label-caps">{mode === "in" ? "no account yet?" : "already have one?"}</span>
          <button
            type="button"
            className="font-chrome text-[12.5px] font-bold tracking-[0.08em] text-accent-text uppercase hover:text-ink"
            onClick={() => {
              setMode(mode === "in" ? "up" : "in");
              setError(null);
            }}
          >
            {mode === "in" ? "create one" : "sign in instead"}
          </button>
        </div>
      </div>
    </div>
  );
}
