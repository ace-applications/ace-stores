import { Link } from "react-router";
import logoWhite from "../../assets/Logo/ACE-Stores-logo-white.png";

/** Shown to visitors while the admin setting `store_hidden` is `"true"`.
 *  Admins never see it: StorefrontGate sends them to the desk. */
export function ComingSoon() {
  return (
    <div className="relative flex min-h-screen flex-col items-center justify-center px-4">
      <div className="flex flex-wrap items-center justify-center gap-4 sm:gap-5">
        <img src={logoWhite} alt="ACE Stores" className="h-9 w-auto sm:h-11" />
        <span className="font-display text-2xl font-extrabold tracking-[-0.02em] text-ink uppercase sm:text-4xl">
          Coming soon
        </span>
      </div>

      {/* tiny admin entry — the only way back into the desk while hidden */}
      <Link
        to="/sign-in?next=%2Fadmin"
        className="absolute inset-x-0 bottom-4 mx-auto w-fit font-chrome text-[10.5px] font-bold tracking-[0.08em] text-faint uppercase transition-colors hover:text-accent-text"
      >
        admin sign in
      </Link>
    </div>
  );
}
