/**
 * Web → native notification route map.
 *
 * Every `target_route` the backend stores is a **web** path (`/fa/workout/today`,
 * `/billing`, `/superadmin/tickets/<id>`). Handing that string to Expo Router
 * lands on `+-not-found`, so taps must be translated first. This module is pure
 * on purpose: the map is the part most likely to drift when either client adds
 * a screen, and it should be testable without a device or the notifications
 * native module.
 */

const EXACT_ROUTES: Record<string, string> = {
  "/billing": "/billing",
  "/notifications": "/notifications",
  "/dashboard": "/dashboard",
  "/settings": "/settings",
  "/nutrition": "/nutrition",
  "/nutrition-log": "/nutrition-log",
  "/progress": "/progress",
  "/training": "/training",
  "/workout": "/workout",
  // The web's "today's workout" page is the phone's workout hub.
  "/workout/today": "/workout",
  "/support": "/support",
  "/clients": "/clients",
};

/** Route families whose deep links the native app already implements. */
const DEEP_LINK_PREFIXES = [
  "/clients/",
  "/support/",
  "/workout/",
  "/training/",
  "/nutrition/",
];

/**
 * Translate a server-side target into an Expo Router path.
 *
 * Returns null when the target is web-only (`/superadmin/tickets/...`), external,
 * or unrecognised — callers then keep the user in the inbox instead of pushing
 * a dead route.
 */
export function mapTargetRoute(target: string | null | undefined): string | null {
  if (!target) return null;

  let path = target.trim();
  if (!path) return null;

  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(path)) {
    if (!path.toLowerCase().startsWith("bashgino://")) return null;
    path = path.slice("bashgino://".length);
    path = `/${path.replace(/^\/+/, "")}`;
  }

  path = path.split(/[?#]/)[0]?.trim() ?? "";
  if (!path.startsWith("/")) path = `/${path}`;
  path = path.replace(/\/+$/, "");
  if (!path || path === "/") return null;

  // Web routes are locale-prefixed; the native shell is not.
  path = path.replace(/^\/(fa|en)(?=\/|$)/, "");
  if (!path) return null;

  const exact = EXACT_ROUTES[path];
  if (exact) return exact;

  for (const prefix of DEEP_LINK_PREFIXES) {
    if (path.length > prefix.length && path.startsWith(prefix)) {
      return path;
    }
  }

  // `/superadmin/tickets/<id>` is a platform-admin web surface with no mobile
  // counterpart; null sends the caller to the inbox rather than a 404.
  return null;
}
