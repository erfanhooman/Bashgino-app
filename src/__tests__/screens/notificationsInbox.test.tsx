import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import { useState, type ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import NotificationsScreen from "@/app/notifications";
import { SnackbarProvider } from "@/components/ui/overlay";
import { notificationCopy } from "@/features/notifications/copy";
import { useNotificationsFeed, useUnreadCount } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { usePushStore } from "@/store/push";
import { ThemeProvider } from "@/theme";
import type { AppNotification, NotificationPage } from "@bashgino/types";

/**
 * Card #49 / M3–M4 — the inbox.
 *
 * The screen must render and mark rows read with push permission denied
 * (inbox-only degrade), and a row tap must follow the mapped route, never the
 * raw web path (`/billing` here; the web-only superadmin target must do
 * nothing).
 */
jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));

jest.mock("expo-localization", () => ({
  useLocales: () => [{ languageCode: "fa", textDirection: "rtl" }],
}));

jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/queries", () => ({
  useNotificationsFeed: jest.fn(),
  useUnreadCount: jest.fn(),
}));

jest.mock("@/services/api/endpoints", () => ({
  markNotificationRead: jest.fn(async () => ({})),
  markAllNotificationsRead: jest.fn(async () => ({})),
}));

// Keep the real route map, but never load the native notifications module in a
// component test; the map is the behaviour under test.
jest.mock("@/services/notifications/link", () => {
  const { mapTargetRoute } = jest.requireActual("@/services/notifications/routes");
  return {
    NOTIFICATION_INBOX_ROUTE: "/notifications",
    openNotificationTarget: (target: string | null | undefined) => {
      const route = mapTargetRoute(target);
      if (!route) return false;
      jest.requireMock("expo-router").router.push(route);
      return true;
    },
  };
});

const fa = notificationCopy.fa;
const mockedMarkRead = jest.mocked(api.markNotificationRead);
const mockedMarkAll = jest.mocked(api.markAllNotificationsRead);

function notification(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: "notif-1",
    organization: "org-1",
    title: "وضعیت اشتراک فضا",
    message: "اشتراک باشگاه وارد دوره تنفس شد.",
    notification_type: "SUBSCRIPTION_STATUS",
    target_route: "/billing",
    is_read: false,
    created_at: "2026-11-26T08:00:00Z",
    ...overrides,
  };
}

function page(results: AppNotification[], next: string | null = null): NotificationPage {
  return { count: results.length, next, previous: null, page_size: 20, results };
}

function feed(result: AppNotification[], overrides: Record<string, unknown> = {}) {
  return {
    data: { pages: [page(result)] },
    isLoading: false,
    isError: false,
    isRefetching: false,
    isFetchingNextPage: false,
    hasNextPage: false,
    refetch: jest.fn(),
    fetchNextPage: jest.fn(),
    ...overrides,
  } as never;
}

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function Providers({ children }: { children: ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
      }),
  );
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <SnackbarProvider>
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        </SnackbarProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function renderScreen() {
  return render(
    <Providers>
      <NotificationsScreen />
    </Providers>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  usePushStore.getState().reset();
  jest.mocked(useNotificationsFeed).mockReturnValue(feed([notification()]));
  jest.mocked(useUnreadCount).mockReturnValue({ data: { unread_count: 1 } } as never);
});

afterEach(() => {
  usePushStore.getState().reset();
});

describe("notification inbox", () => {
  it("renders the inbox when push permission is denied (inbox-only degrade)", async () => {
    usePushStore.setState({ status: "denied", token: null });
    jest
      .mocked(useNotificationsFeed)
      .mockReturnValue(
        feed([
          notification(),
          notification({ id: "n2", title: "گزارش امنیتی ورود", is_read: true }),
        ]),
      );

    const view = await renderScreen();

    expect(view.getByText(fa.title)).toBeTruthy();
    expect(view.getByText("وضعیت اشتراک فضا")).toBeTruthy();
    expect(view.getByText(fa.pushDeniedTitle)).toBeTruthy();
    // No error/empty state: the list is fully usable without a push token.
    expect(view.queryByText(fa.emptyTitle)).toBeNull();
    expect(view.queryByText(fa.error)).toBeNull();
  });

  it("marks an unread row read and follows the mapped route", async () => {
    const view = await renderScreen();

    await fireEvent.press(view.getByText("وضعیت اشتراک فضا"));

    await waitFor(() =>
      expect(mockedMarkRead).toHaveBeenCalledWith("org-1", "notif-1"),
    );
    expect(router.push).toHaveBeenCalledWith("/billing");
  });

  it("does not follow a web-only target or re-mark a read row", async () => {
    const webOnly = notification({
      id: "notif-2",
      title: "تیکت پشتیبانی",
      notification_type: "SUPPORT_TICKET_NEW",
      target_route: "/superadmin/tickets/ticket-1",
      is_read: true,
    });
    jest.mocked(useNotificationsFeed).mockReturnValue(feed([webOnly]));

    const view = await renderScreen();
    await fireEvent.press(view.getByText("تیکت پشتیبانی"));

    expect(mockedMarkRead).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });

  it("marks every row read from the header action", async () => {
    const view = await renderScreen();

    await fireEvent.press(view.getByText(fa.markAll));

    await waitFor(() => expect(mockedMarkAll).toHaveBeenCalledWith("org-1"));
  });

  it("loads the next page when the inbox has more rows", async () => {
    const fetchNextPage = jest.fn();
    jest
      .mocked(useNotificationsFeed)
      .mockReturnValue(feed([notification()], { hasNextPage: true, fetchNextPage }));

    const view = await renderScreen();
    await fireEvent.press(view.getByText(fa.loadMore));

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });
});
