/** Storefront navigation tabs that admins can hide from settings. */
export const STOREFRONT_TABS = [
  { id: "assets", label: "Assets", to: "/catalog" },
  { id: "apps", label: "Apps", to: "/apps" },
  { id: "library", label: "Library", to: "/library" },
] as const;

export type StorefrontTabId = (typeof STOREFRONT_TABS)[number]["id"];

/** Hidden tab ids from the admin setting. Unknown ids are ignored. */
export function hiddenStorefrontTabs(value?: string): StorefrontTabId[] {
  const allowed = new Set<string>(STOREFRONT_TABS.map((tab) => tab.id));
  return [
    ...new Set(
      (value ?? "")
        .split(",")
        .filter((id): id is StorefrontTabId => allowed.has(id)),
    ),
  ];
}
