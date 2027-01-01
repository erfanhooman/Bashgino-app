import type { AppNotification } from "@bashgino/types";

import { apiRequest } from "@/services/api/client";
import {
  getNotifications,
  registerExpoPushToken,
  unregisterExpoPushToken,
} from "@/services/api/endpoints";

/**
 * Card #49 / M1 — the wire contract.
 *
 * These pin the two things the backend team owns and the app must not guess:
 * the paginated inbox envelope and the Expo-token upsert/delete endpoint. The
 * backend's own suite covers server behaviour; this is the client half.
 */
jest.mock("@/services/api/client", () => ({
  apiRequest: jest.fn(),
  saveTokens: jest.fn(),
}));

const mockedRequest = apiRequest as unknown as jest.Mock;

function notification(overrides: Partial<AppNotification> = {}): AppNotification {
  return {
    id: "notif-1",
    organization: "org-1",
    title: "وضعیت اشتراک فضا: دوره تنفس",
    message: "اشتراک باشگاه به پایان رسید و وارد دوره تنفس شد.",
    notification_type: "SUBSCRIPTION_STATUS",
    target_route: "/billing",
    is_read: false,
    created_at: "2026-11-26T08:00:00Z",
    ...overrides,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("notification inbox pagination", () => {
  it("reads the DRF page envelope and sends page/page_size", async () => {
    mockedRequest.mockResolvedValueOnce({
      count: 27,
      next: "https://api.bashgino.ir/api/v1/notifications/?page=3",
      previous: "https://api.bashgino.ir/api/v1/notifications/?page=1",
      page_size: 20,
      results: [notification()],
    });

    const page = await getNotifications("org-1", { page: 2, pageSize: 20 });

    expect(mockedRequest).toHaveBeenCalledWith(
      "/api/v1/notifications/?page=2&page_size=20",
      { orgId: "org-1" },
    );
    expect(page.count).toBe(27);
    expect(page.next).toContain("page=3");
    expect(page.results).toHaveLength(1);
    expect(page.results[0]?.notification_type).toBe("SUBSCRIPTION_STATUS");
  });

  it("normalises a bare array from an older deployment into one page", async () => {
    mockedRequest.mockResolvedValueOnce([notification({ id: "legacy" })]);

    const page = await getNotifications(null);

    expect(page).toMatchObject({
      count: 1,
      next: null,
      previous: null,
      results: [{ id: "legacy" }],
    });
  });
});

describe("Expo push token contract", () => {
  it("upserts by token on the documented endpoint", async () => {
    const payload = {
      token: "ExponentPushToken[device-1]",
      platform: "android" as const,
      device_name: "Pixel 8",
    };
    mockedRequest.mockResolvedValue({
      id: "row-1",
      ...payload,
      created_at: "2026-11-26T08:00:00Z",
      updated_at: "2026-11-26T08:00:00Z",
    });

    await registerExpoPushToken(payload);
    // Re-registration — the server's unique token is the upsert key.
    await registerExpoPushToken(payload);

    expect(mockedRequest).toHaveBeenNthCalledWith(
      1,
      "/api/v1/notifications/push-token/",
      { method: "POST", body: payload },
    );
    expect(mockedRequest).toHaveBeenNthCalledWith(
      2,
      "/api/v1/notifications/push-token/",
      { method: "POST", body: payload },
    );
  });

  it("deletes the device token by body on sign-out", async () => {
    mockedRequest.mockResolvedValueOnce({ message: "Push token removed.", deleted: 1 });

    const result = await unregisterExpoPushToken("ExponentPushToken[device-1]");

    expect(mockedRequest).toHaveBeenCalledWith(
      "/api/v1/notifications/push-token/",
      { method: "DELETE", body: { token: "ExponentPushToken[device-1]" } },
    );
    expect(result.deleted).toBe(1);
  });
});
