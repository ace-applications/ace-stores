import type { Route } from "./+types/authorize";
import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { desktopAuthorize, desktopLogin, fetchApp, type DesktopAuthorizeQuery } from "../lib/api";
import { ApiError, friendlyError } from "../lib/errors";

export function meta({}: Route.MetaArgs) {
  // Desktop sign-in handoff — never indexed.
  return [{ title: "Sign in — ACE Stores" }, { name: "robots", content: "noindex, nofollow" }];
}

const REQUIRED = [
  "client_id",
  "redirect_uri",
  "response_type",
  "code_challenge",
  "code_challenge_method",
  "state",
] as const;

type Query = DesktopAuthorizeQuery;

const BLOCKED_PROTOCOLS = new Set(["javascript:", "data:", "vbscript:", "file:", "blob:"]);

/** Plain-language message for a sign-in link that the API refused. The API's
 *  own text talks about client_id and redirect_uri, which buyers never see. */
function startErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 404 || err.status === 403) {
      return "This app is not available for sign-in right now. Open the sign-in from the app again.";
    }
    if (err.status === 400 && err.serverMessage?.includes("redirect_uri")) {
      return "This sign-in link does not match this app. Open the sign-in from the app again.";
    }
    if (err.status === 400) {
      return "This sign-in link is incomplete. Open the sign-in from the app again.";
    }
  }
  return friendlyError(err, "We couldn't start the app sign-in. Try again.");
}

function readQuery(params: URLSearchParams): Query | null {
  const out = {} as Record<string, string>;
  for (const key of REQUIRED) {
    const value = params.get(key);
    if (!value) return null;
    out[key] = value;
  }
  const nonce = params.get("nonce");
  return {
    client_id: out.client_id,
    redirect_uri: out.redirect_uri,
    response_type: out.response_type,
    code_challenge: out.code_challenge,
    code_challenge_method: out.code_challenge_method,
    state: out.state,
    ...(nonce ? { nonce } : {}),
  };
}

/** `/authorize` — the browser half of the desktop app authorization flow.
 *  Full flow: ace-backend/docs/desktop-app-auth.md. */
export default function Authorize() {
  const [searchParams] = useSearchParams();
  const query = readQuery(searchParams);
  const [appName, setAppName] = useState<string | null>(null);
  const [stage, setStage] = useState<"checking" | "signin" | "redirect" | "error">(
    query ? "checking" : "error",
  );
  const [error, setError] = useState<string | null>(
    query ? null : "This sign-in link is incomplete. Open the sign-in from the app again.",
  );
  const [redirectHref, setRedirectHref] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const returnTo = `/authorize?${searchParams.toString()}`;

  const sendCode = (redirectUri: string, code: string, state: string, nonce?: string | null) => {
    // The SDK's loopback listener reads query parameters from the request line;
    // a fragment never reaches it. Native-app redirects are query-based too.
    let target: URL;
    try {
      target = new URL(redirectUri);
    } catch {
      setError("This sign-in link has an invalid return address. Open the sign-in from the app again.");
      setStage("error");
      return;
    }
    const allowedScheme =
      !BLOCKED_PROTOCOLS.has(target.protocol) &&
      (target.protocol === "http:" || target.protocol === "https:" || redirectUri.includes(":/"));
    if (!allowedScheme) {
      setError("This sign-in link has an unsafe return address. Open the sign-in from the app again.");
      setStage("error");
      return;
    }
    target.searchParams.set("code", code);
    target.searchParams.set("state", state);
    if (nonce) target.searchParams.set("nonce", nonce);
    const href = target.toString();
    setRedirectHref(href);
    setStage("redirect");
    window.location.replace(href);
  };

  useEffect(() => {
    if (!query || started.current) return;
    started.current = true;
    void fetchApp(query.client_id)
      .then((app) => setAppName(app.name))
      .catch(() => {});
    void desktopAuthorize(query)
      .then((res) => {
        if (res.code) sendCode(res.redirectUri || query.redirect_uri, res.code, res.state || query.state, res.nonce);
        else setStage("signin");
      })
      .catch((err) => {
        setError(startErrorMessage(err));
        setStage("error");
      });
  }, [query]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!query || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await desktopLogin({
        email: email.trim(),
        password,
        clientId: query.client_id,
        redirectUri: query.redirect_uri,
        codeChallenge: query.code_challenge,
        codeChallengeMethod: "S256",
        state: query.state,
        ...(query.nonce ? { nonce: query.nonce } : {}),
      });
      if (res.code) {
        sendCode(res.redirectUri || query.redirect_uri, res.code, res.state || query.state, res.nonce);
      } else {
        setError("The app did not receive a sign-in code. Try again.");
      }
    } catch (err) {
      setError(friendlyError(err, "We couldn't sign you in. Try again."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-md px-4 pt-16 pb-16 sm:px-6">
      <div className="panel-raised rounded-2xl p-8">
        <h1 className="font-display text-3xl font-extrabold tracking-[-0.02em] text-ink uppercase">
          {stage === "redirect"
            ? "Opening the app…"
            : stage === "error"
              ? "Couldn't start sign-in"
              : "Sign in to continue"}
        </h1>
        {stage !== "error" && (
          <p className="mt-2 text-[13.5px] leading-relaxed text-dim">
            {appName ? (
              <>
                Sign in with your ACE account to authorize{" "}
                <span className="text-ink">{appName}</span>.
              </>
            ) : (
              "Sign in with your ACE account to authorize the app."
            )}
          </p>
        )}

        {stage === "checking" && (
          <p className="mt-6 text-[13.5px] text-dim" role="status">
            Checking your session…
          </p>
        )}

        {stage === "redirect" && redirectHref && (
          <div className="mt-6">
            <p className="text-[13.5px] text-dim" role="status">
              Your ACE account is approved. If the app does not open, use the link below.
            </p>
            <a href={redirectHref} className="btn btn-primary mt-4 w-full">
              continue to the app
            </a>
          </div>
        )}

        {stage === "signin" && query && (
          <form onSubmit={(e) => void submit(e)} className="mt-6 space-y-4">
            <label className="block">
              <span className="label-caps">email</span>
              <input
                type="email"
                className="field mt-1.5 w-full"
                value={email}
                maxLength={200}
                autoComplete="email"
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </label>
            <label className="block">
              <span className="label-caps">password</span>
              <input
                type="password"
                className="field mt-1.5 w-full"
                value={password}
                maxLength={200}
                autoComplete="current-password"
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </label>
            {error && (
              <p className="text-[13px] text-danger" role="alert">
                {error}
              </p>
            )}
            <button
              type="submit"
              className="btn btn-accent w-full"
              disabled={busy}
              data-busy={busy || undefined}
            >
              {busy ? "signing in…" : "sign in and continue"}
            </button>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-hairline pt-4">
              <Link
                to={`/sign-in?mode=up&next=${encodeURIComponent(returnTo)}`}
                className="label-caps text-accent-text hover:text-ink"
              >
                create an account
              </Link>
              <Link
                to={`/forgot-password?next=${encodeURIComponent(returnTo)}`}
                className="label-caps text-accent-text hover:text-ink"
              >
                forgot password?
              </Link>
            </div>
          </form>
        )}

        {stage === "error" && (
          <div className="mt-6">
            {error && (
              <p className="text-[13px] text-danger" role="alert">
                {error}
              </p>
            )}
            <Link to="/" className="btn btn-ghost mt-5 w-full">
              back to the store
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
