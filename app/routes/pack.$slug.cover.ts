import { redirect } from "react-router";
import { fetchCatalog } from "../lib/api";
import { abs } from "../lib/seo";
import logoMain from "../../assets/Logo/ACE-Stores-logo-white.png";

/**
 * A stable, non-expiring cover URL for one pack.
 *
 * The catalog's `imageUrl` is a presigned GET that dies in 300 s, so og:image
 * and the Product JSON-LD cannot point at it: a crawler or a social scraper
 * reads the page later and would find a dead image. This route mints a fresh
 * URL at fetch time instead, and falls back to the logo when a pack has no
 * thumbnail (unset bucket, or none uploaded).
 */
export async function loader({ params, request }: { params: { slug?: string }; request: Request }) {
  const packs = await fetchCatalog().catch(() => []);
  const pack = packs.find((p) => p.slug === params.slug);
  return redirect(pack?.imageUrl ?? abs(logoMain, request), 302);
}
