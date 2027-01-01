import { act, renderHook, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";

import {
  attachNotificationListeners,
  configureNotificationHandler,
  readColdStartNotification,
  registerForPush,
  type NotificationBridgeHandlers,
} from "@/services/notifications/push";
import { openNotificationTarget } from "@/services/notifications/link";
import { queryClient } from "@/services/query";
import { useSession } from "@/store/session";
import { usePushStore } from "@/store/push";

import {
  useNotificationBridge,
  usePushNotifications,
} from "@/hooks/usePushNotifications";

/**
 * Card #49 / M2 — the foreground bridge.
 *
 * A push that arrives while the app is open must refresh the inbox and unread
 * badge immediately (not wait for the 30s staleTime), and a tap must go through
 * the web→native map with the inbox as the fallback for web-only targets.
 */
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));

jest.mock("@/services/notifications/push", () => ({
  configureNotificationHandler: jest.fn(),
  registerForPush: jest.fn(),
  attachNotificationListeners: jest.fn(),
  readColdStartNotification: jest.fn(() => null),
}));

jest.mock("@/services/notifications/link", () => ({
  openNotificationTarget: jest.fn(),
  NOTIFICATION_INBOX_ROUTE: "/notifications",
}));

let handlers: NotificationBridgeHandlers = {};

beforeEach(() => {
  handlers = {};
  jest.clearAllMocks();
  useSession.setState({ status: "authenticated" });
  usePushStore.getState().reset();
  jest.mocked(registerForPush).mockResolvedValue({
    status: "granted",
    token: "ExponentPushToken[device-1]",
  });
  jest.mocked(attachNotificationListeners).mockImplementation((next) => {
    handlers = next;
    return jest.fn();
  });
  jest.mocked(readColdStartNotification).mockReturnValue(null);
  jest.mocked(openNotificationTarget).mockReturnValue(true);
});

describe("usePushNotifications registration", () => {
  it("registers once authenticated and records the push status", async () => {
    await renderHook(() => usePushNotifications());

    await waitFor(() => expect(registerForPush).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(usePushStore.getState().status).toBe("granted"));
    expect(usePushStore.getState().token).toBe("ExponentPushToken[device-1]");
    expect(configureNotificationHandler).toHaveBeenCalled();
  });

  it("does not register while the session is anonymous", async () => {
    useSession.setState({ status: "anonymous" });

    await renderHook(() => usePushNotifications());

    expect(registerForPush).not.toHaveBeenCalled();
    expect(attachNotificationListeners).not.toHaveBeenCalled();
  });
});

describe("useNotificationBridge", () => {
  it("invalidates the inbox and unread queries on a foreground push", async () => {
    const invalidate = jest
      .spyOn(queryClient, "invalidateQueries")
      .mockResolvedValue(undefined);

    await renderHook(() => useNotificationBridge());
    await waitFor(() => expect(attachNotificationListeners).toHaveBeenCalled());

    await act(async () => {
      handlers.onNotification?.({ type: "PLAN_UPDATE" });
    });

    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["notifications"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["unread"] });
  });

  it("routes a tapped push through the target map", async () => {
    await renderHook(() => useNotificationBridge());
    await waitFor(() => expect(attachNotificationListeners).toHaveBeenCalled());

    await act(async () => {
      handlers.onResponse?.({ url: "/billing" });
    });

    expect(openNotificationTarget).toHaveBeenCalledWith("/billing");
    expect(router.push).not.toHaveBeenCalled();
  });

  it("falls back to the inbox when the target is web-only", async () => {
    jest.mocked(openNotificationTarget).mockReturnValue(false);

    await renderHook(() => useNotificationBridge());
    await waitFor(() => expect(attachNotificationListeners).toHaveBeenCalled());

    await act(async () => {
      handlers.onResponse?.({ url: "/superadmin/tickets/ticket-1" });
    });

    expect(router.push).toHaveBeenCalledWith("/notifications");
  });

  it("consumes a cold-start notification once the shell is authenticated", async () => {
    jest.mocked(readColdStartNotification).mockReturnValue({ url: "/fa/workout/today" });

    await renderHook(() => useNotificationBridge());
    await waitFor(() => expect(readColdStartNotification).toHaveBeenCalledTimes(1));

    expect(openNotificationTarget).toHaveBeenCalledWith("/fa/workout/today");
  });
});
