import { Outlet, useLocation, useRouteLoaderData } from "react-router";
import { StorefrontGate } from "../components/AdminGate";
import { ComingSoon } from "../components/ComingSoon";

/**
 * Every shop route hangs off this, so staff are kept out in one place.
 * No Shell here: routes that need a page frame already apply their own,
 * and several of them render one per step.
 *
 * When the admin hides the store (`store_hidden`), non-admins see the
 * coming-soon page instead of any route content; StorefrontGate still sends
 * signed-in admins to /admin. Auth routes stay reachable so an admin can sign
 * in from the coming-soon button.
 */
export default function StorefrontLayout() {
  const { pathname } = useLocation();
  const root = useRouteLoaderData("root") as { storeHidden?: boolean } | undefined;
  const hidden = root?.storeHidden ?? false;
  const authPath =
    pathname === "/sign-in" || pathname === "/forgot-password" || pathname === "/reset-password";

  if (hidden) {
    return <StorefrontGate>{authPath ? <Outlet /> : <ComingSoon />}</StorefrontGate>;
  }

  return (
    <StorefrontGate>
      <Outlet />
    </StorefrontGate>
  );
}
