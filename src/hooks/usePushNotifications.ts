/**
 * The app-wide push bridge.
 *
 * Registration and the event listeners are separate hooks on purpose: the
 * listener bridge is synchronous wiring, while registration owns an async
 * permission prompt / token call. `usePushNotifications` composes both for the
 * root layout, and tests can exercise either half without the other's effects.
 */
import { router } from "expo-router";
import { useEffect } from "react";

import type { PushNotificationData } from "@bashgino/types";

import { queryClient } from "@/services/query";
import {
  NOTIFICATION_INBOX_ROUTE,
  openNotificationTarget,
} from "@/services/notifications/link";
import {
  attachNotificationListeners,
  configureNotificationHandler,
  readColdStartNotification,
  registerForPush,
} from "@/services/notifications/push";
import { useSession } from "@/store/session";
import { usePushStore } from "@/store/push";

function invalidateInbox(): void {
  // Prefix invalidation, not the active org's exact key: Expo tokens are
  // user-level and a push may belong to a workspace that is not on screen.
  void queryClient.invalidateQueries({ queryKey: ["notifications"] });
  void queryClient.invalidateQueries({ queryKey: ["unread"] });
}

function routeFromPush(data: PushNotificationData): void {
  if (!openNotificationTarget(data.url)) {
    router.push(NOTIFICATION_INBOX_ROUTE as never);
  }
}

/** Ask for permission and upsert this device's Expo token. Best-effort. */
export function usePushRegistration(): void {
  const status = useSession((state) => state.status);

  useEffect(() => {
    if (status !== "authenticated") return;
    let cancelled = false;
    void registerForPush().then((result) => {
      if (cancelled) return;
      usePushStore.getState().setRegistration(result.status, result.token ?? null);
    });
    return () => {
      cancelled = true;
    };
  }, [status]);
}

/** Invalidate on arrival and route on tap, for the life of the session. */
export function useNotificationBridge(): void {
  const status = useSession((state) => state.status);

  useEffect(() => {
    if (status !== "authenticated") return;

    const detach = attachNotificationListeners({
      onNotification: invalidateInbox,
      onResponse: routeFromPush,
    });

    const coldStart = readColdStartNotification();
    if (coldStart) routeFromPush(coldStart);

    return detach;
  }, [status]);
}

export function usePushNotifications(): void {
  useEffect(() => {
    configureNotificationHandler();
  }, []);

  usePushRegistration();
  useNotificationBridge();
}
