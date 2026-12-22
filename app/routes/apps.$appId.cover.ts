import { redirect } from "react-router";
import { fetchApp } from "../lib/api";
import { abs } from "../lib/seo";
import logoMain from "../../assets/Logo/ACE-Stores-logo-white.png";

/**
 * Stable, non-expiring cover URL for one app — mirrors pack.$slug.cover:
 * og:image and JSON-LD cannot point at the presigned thumbnail (300 s TTL),
 * so this route mints a fresh URL at fetch time and falls back to the logo.
 */
export async function loader({ params, request }: { params: { appId?: string }; request: Request }) {
  const app = await fetchApp(params.appId ?? "").catch(() => null);
  return redirect(app?.thumbnailUrl ?? abs(logoMain, request), 302);
}
