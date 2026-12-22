import { Link, NavLink, useLocation } from "react-router";
import { useEffect, useState } from "react";
import { useStore } from "../lib/store";
import { authClient, settingsCached } from "../lib/api";
import { isAdmin } from "../lib/session";
import logoWhite from "../../assets/Logo/ACE-Stores-logo-white.png";

const LINK = "font-chrome text-[12.5px] font-bold tracking-[0.08em] uppercase px-1.5 py-3 transition-colors sm:px-3";

const BUYER_STRIP = "One price per pack · downloads unlock when we confirm your transfer";

/** The desk's one menu. admin.layout reuses it for the skeleton's section
 *  label, so the header and the page can never drift into two navigations. */
export const DESK_NAV = [
  { to: "/admin", label: "Overview" },
  { to: "/admin/orders", label: "Orders" },
  { to: "/admin/products", label: "Assets" },
  { to: "/admin/apps", label: "Apps" },
  { to: "/admin/licenses", label: "Licenses" },
  { to: "/admin/users", label: "Users" },
  { to: "/admin/tags", label: "Tags" },
  { to: "/admin/audit", label: "Audit" },
  { to: "/admin/settings", label: "Settings" },
] as const;

/**
 * Two surfaces, one header. Staff land on the desk and never see shop links;
 * buyers and anonymous visitors see the store and never see the desk. The strip
 * above each says which one they are in — copy that matches the surface, because
 * "downloads unlock when we confirm" is a promise the desk must not make.
 */
export function Nav() {
  const { cart } = useStore();
  const location = useLocation();
  const { data: session } = authClient.useSession();
  const [announcement, setAnnouncement] = useState<string | null>(null);
  // standing on the sign-in page would loop ?next=/sign-in back onto itself
  const next = location.pathname === "/sign-in" ? "/" : location.pathname + location.search;
  // the app sign-in handoff is an account action: show store chrome to staff too
  const desk = isAdmin(session?.user) && location.pathname !== "/authorize";

  // admin can replace the buyer strip copy; a failed read keeps the house copy
  useEffect(() => {
    if (desk) return;
    void settingsCached()
      .then((s) => setAnnouncement(s.announcement ?? null))
      .catch(() => {});
  }, [desk]);

  return (
    // pinned only where it is one row tall; on a phone the strip + wrapped nav
    // would hold a third of the screen hostage while scrolling
    <header className="z-40 sm:sticky sm:top-0">
      {/* announcement strip — product truth, not a fake promotion */}
      <div className="bg-accent px-4 py-2 text-center">
        <p className="font-chrome text-[12px] leading-snug font-bold tracking-[0.08em] break-words text-ground uppercase">
          {desk
            ? "Staff desk · orders, assets, apps, licensing, users"
            : announcement?.trim() || BUYER_STRIP}
        </p>
      </div>

      <div className="border-b border-hairline bg-ground/95 backdrop-blur-sm">
        <div className="mx-auto flex min-h-16 max-w-6xl flex-wrap items-center gap-2 px-4 sm:gap-4 sm:px-6">
          <Link to={desk ? "/admin" : "/"} className="flex shrink-0 items-center gap-3" aria-label="ACE Stores home">
            <img src={logoWhite} alt="ACE Stores" className="h-8 w-auto sm:h-9" />
          </Link>

          {/* its own row on narrow screens: a sideways-scrolling header hid links
              entirely on a 320px phone, with no affordance that more existed */}
          <nav
            className="order-2 flex w-full min-w-0 flex-wrap items-center gap-0 sm:order-none sm:w-auto sm:flex-1 sm:justify-end sm:gap-2"
            aria-label={desk ? "Desk" : "Store"}
          >
            {desk ? (
              <>
                {DESK_NAV.map((l) => (
                  <NavLink
                    key={l.to}
                    to={l.to}
                    end={l.to === "/admin"}
                    className={({ isActive }) =>
                      `${LINK} ${isActive ? "text-accent-text" : "text-dim hover:text-ink"}`
                    }
                  >
                    {l.label}
                  </NavLink>
                ))}
              </>
            ) : (
              <>
                {/* Cart stays first on narrow screens: it is the only route into
                    the cart, and the session block would push it off-canvas. */}
                <NavLink
                  to="/catalog"
                  className={({ isActive }) =>
                    `${LINK} ${isActive ? "text-accent-text" : "text-dim hover:text-ink"}`
                  }
                >
                  Assets
                </NavLink>
                <NavLink
                  to="/apps"
                  className={({ isActive }) =>
                    `${LINK} ${isActive ? "text-accent-text" : "text-dim hover:text-ink"}`
                  }
                >
                  Apps
                </NavLink>
                <NavLink
                  to="/library"
                  className={({ isActive }) =>
                    `${LINK} ${isActive ? "text-accent-text" : "text-dim hover:text-ink"}`
                  }
                >
                  Library
                </NavLink>
                {session?.user && (
                  <NavLink
                    to="/account"
                    className={({ isActive }) =>
                      `${LINK} ${isActive ? "text-accent-text" : "text-dim hover:text-ink"}`
                    }
                  >
                    Account
                  </NavLink>
                )}
                <NavLink
                  to="/checkout"
                  aria-label={`Cart, ${cart.length} item${cart.length === 1 ? "" : "s"}`}
                  className={({ isActive }) =>
                    `-order-1 flex items-center gap-2 rounded-lg border px-2.5 py-3 font-bold tracking-[0.08em] uppercase transition-colors sm:order-none sm:ms-1 sm:px-3.5 ${
                      isActive
                        ? "border-accent text-accent-text"
                        : cart.length > 0
                          ? "border-accent/60 text-accent-text"
                          : "border-hairline text-dim hover:border-ink hover:text-ink"
                    }`
                  }
                >
                  <span aria-hidden>Cart</span>
                  <span className="tnum">[{String(cart.length).padStart(2, "0")}]</span>
                </NavLink>
              </>
            )}
          </nav>
          <div className="flex shrink-0 items-center gap-1">
            {session?.user ? (
              <>
                <span className="hidden max-w-[10rem] truncate font-bold tracking-[0.08em] text-dim uppercase sm:block">
                  {session.user.email}
                </span>
                <button
                  type="button"
                  className={`${LINK} text-dim hover:text-ink`}
                  onClick={() => void authClient.signOut()}
                >
                  sign out
                </button>
              </>
            ) : (
              <NavLink
                to={`/sign-in?next=${encodeURIComponent(next)}`}
                className={({ isActive }) =>
                  `${LINK} ${isActive ? "text-accent-text" : "text-dim hover:text-ink"}`
                }
              >
                Sign in
              </NavLink>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}
