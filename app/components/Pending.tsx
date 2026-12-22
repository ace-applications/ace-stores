import { useLocation, useNavigation, useRevalidator } from "react-router";

/**
 * Loading feedback for the shop side, in the same language as the desk
 * (admin.layout): a sweep bar on every navigation and revalidation, and — when
 * the click leads to a different page — that page's skeleton instead of a
 * frozen outgoing one. Same-page changes (catalog filters, paging) keep their
 * content and only get the bar, because replacing a grid the reader is looking
 * at would cost more than it explains.
 */

export function RouteProgress() {
  const navigation = useNavigation();
  const revalidator = useRevalidator();
  if (navigation.state === "idle" && revalidator.state === "idle") return null;
  return <div className="desk-progress" aria-hidden="true" />;
}

/** the pending navigation's path when it leaves the current page, else null */
export function useRouteChange() {
  const navigation = useNavigation();
  const { pathname } = useLocation();
  const target = navigation.location?.pathname;
  if (navigation.state !== "loading" || !target || target === pathname) return null;
  return target;
}

/** Panel rows — in-page reads (session, shelf) use this, so a slow fetch is a
 *  shape on screen instead of a paragraph that says nothing. */
export function RowsSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-4" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="panel rounded-2xl p-5">
          <div className="skeleton h-3 w-24" />
          <div className="skeleton mt-3 h-5 w-3/5" />
          <div className="skeleton mt-2 h-4 w-2/5" />
        </div>
      ))}
    </div>
  );
}

function CardSkeleton() {
  return (
    <div className="panel overflow-hidden rounded-2xl">
      <div className="skeleton skeleton-flush aspect-square w-full" />
      <div className="space-y-2 p-4">
        <div className="skeleton h-3 w-16" />
        <div className="skeleton h-4 w-4/5" />
        <div className="skeleton h-4 w-24" />
      </div>
    </div>
  );
}

/** catalog and home: heading, optional filter bar, card grid */
function GridSkeleton({ chips }: { chips: boolean }) {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <div className="skeleton h-10 w-72 max-w-full" />
      {chips && (
        <div className="mt-6 flex flex-wrap items-center gap-2 rounded-2xl border border-hairline bg-panel px-5 py-4">
          {[72, 132, 108, 56, 64, 52].map((w) => (
            <div key={w} className="skeleton skeleton-pill h-8" style={{ width: w }} />
          ))}
        </div>
      )}
      <div className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-3 xl:grid-cols-4">
        {Array.from({ length: 8 }, (_, i) => (
          <CardSkeleton key={i} />
        ))}
      </div>
    </div>
  );
}

/** pack detail: cover beside the buy column */
function DetailSkeleton() {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-10 sm:px-6">
      <div className="skeleton h-4 w-48 max-w-full" />
      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[7fr_5fr]">
        <div className="skeleton skeleton-card aspect-square w-full" />
        <div>
          <div className="skeleton h-3 w-24" />
          <div className="skeleton mt-4 h-10 w-4/5" />
          <div className="skeleton mt-5 h-4 w-full" />
          <div className="skeleton mt-2 h-4 w-11/12" />
          <div className="skeleton mt-2 h-4 w-3/5" />
          <div className="skeleton mt-8 h-7 w-28" />
          <div className="skeleton mt-6 h-12 w-full sm:w-64" />
          <div className="skeleton mt-8 h-10 w-full" />
          <div className="skeleton mt-3 h-10 w-full" />
        </div>
      </div>
    </div>
  );
}

/** library, account, checkout, policies: heading plus stacked rows */
function ListSkeleton() {
  return (
    <div className="mx-auto max-w-3xl px-4 pt-10 sm:px-6">
      <div className="skeleton h-9 w-64 max-w-full" />
      <div className="skeleton mt-3 h-4 w-80 max-w-full" />
      <div className="mt-8">
        <RowsSkeleton count={3} />
      </div>
    </div>
  );
}

/** Skeleton shaped like the destination, chosen from its path. */
export function PageSkeleton({ path }: { path: string }) {
  const shape =
    path.startsWith("/pack/") || path.startsWith("/apps/") ? (
      <DetailSkeleton />
    ) : path === "/" ? (
      <GridSkeleton chips={false} />
    ) : path === "/apps" ? (
      <GridSkeleton chips={false} />
    ) : path.startsWith("/catalog") ? (
      <GridSkeleton chips />
    ) : (
      <ListSkeleton />
    );

  return (
    <div aria-busy="true">
      <span className="sr-only" role="status">
        Loading page
      </span>
      {shape}
    </div>
  );
}
