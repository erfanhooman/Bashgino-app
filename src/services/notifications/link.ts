/**
 * Navigation side of notifications, kept apart from the native registration
 * module: the session store imports `unregisterForPush`, and it must not pull
 * Expo Router into every test or non-UI entry point.
 */
import { router } from "expo-router";

import { mapTargetRoute } from "./routes";

/** Where a tapped push lands when it carries no usable route. */
export const NOTIFICATION_INBOX_ROUTE = "/notifications";

/** Navigate to a mapped target. Returns false when the target is web-only. */
export function openNotificationTarget(target: string | null | undefined): boolean {
  const route = mapTargetRoute(target);
  if (!route) return false;
  router.push(route as never);
  return true;
}
