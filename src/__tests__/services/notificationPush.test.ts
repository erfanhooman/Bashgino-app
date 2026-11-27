import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import * as api from "@/services/api/endpoints";
import {
  PUSH_TOKEN_STORAGE_KEY,
  isPermissionGranted,
  registerForPush,
  resolveExpoProjectId,
  unregisterForPush,
} from "@/services/notifications/push";

/**
 * Card #49 / M2 — device registration.
 *
 * The three load-bearing outcomes:
 *  1. granted + project id → POST the token (the server upserts by token);
 *  2. denied → no token request, no API call, status `denied` (inbox degrades);
 *  3. no project id → `unavailable`, not an exception.
 * plus the DELETE on sign-out so a shared gym phone stops receiving the old
 * account's pushes.
 */
jest.mock("expo-constants", () => ({
  __esModule: true,
  default: {
    expoConfig: { extra: { eas: { projectId: "project-1" } } },
    easConfig: undefined,
    deviceName: "Pixel 8",
  },
}));

jest.mock("expo-notifications", () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(async () => null),
  getPermissionsAsync: jest.fn(),
  requestPermissionsAsync: jest.fn(),
  getExpoPushTokenAsync: jest.fn(),
  addNotificationReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponse: jest.fn(() => null),
  clearLastNotificationResponse: jest.fn(),
}));

jest.mock("@/services/api/endpoints", () => ({
  registerExpoPushToken: jest.fn(),
  unregisterExpoPushToken: jest.fn(),
}));

const mockedGetPermissions = jest.mocked(Notifications.getPermissionsAsync);
const mockedRequestPermissions = jest.mocked(Notifications.requestPermissionsAsync);
const mockedGetToken = jest.mocked(Notifications.getExpoPushTokenAsync);
const mockedSetChannel = jest.mocked(Notifications.setNotificationChannelAsync);
const mockedRegister = jest.mocked(api.registerExpoPushToken);
const mockedUnregister = jest.mocked(api.unregisterExpoPushToken);

function permission(granted: boolean): Notifications.NotificationPermissionsStatus {
  return {
    status: granted ? "granted" : "denied",
    granted,
    canAskAgain: true,
    expires: "never",
    ios: { status: granted ? 2 : 1 },
  } as Notifications.NotificationPermissionsStatus;
}

const initialExpoConfig = (Constants as unknown as { expoConfig?: unknown }).expoConfig;

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  (Constants as unknown as { expoConfig: unknown }).expoConfig = {
    extra: { eas: { projectId: "project-1" } },
  };
  (Constants as unknown as { deviceName?: string }).deviceName = "Pixel 8";
});

afterEach(() => {
  (Constants as unknown as { expoConfig?: unknown }).expoConfig = initialExpoConfig;
});

describe("Expo push registration", () => {
  it("creates the Android channel before requesting a token", async () => {
    const platform = jest.replaceProperty(Platform, "OS", "android");
    mockedGetPermissions.mockResolvedValue(permission(true));
    mockedGetToken.mockResolvedValue({
      data: "ExponentPushToken[device-1]",
      type: "expo",
    });
    mockedRegister.mockResolvedValue({} as never);

    const result = await registerForPush();

    expect(result).toEqual({
      status: "granted",
      token: "ExponentPushToken[device-1]",
    });
    expect(mockedSetChannel).toHaveBeenCalledWith(
      "default",
      expect.objectContaining({ name: "اعلان‌های باشگینو" }),
    );
    expect(mockedRegister).toHaveBeenCalledWith({
      token: "ExponentPushToken[device-1]",
      platform: "android",
      device_name: "Pixel 8",
    });
    // Android 13 shows the permission prompt only after a channel exists.
    expect(mockedSetChannel.mock.invocationCallOrder[0]).toBeLessThan(
      mockedGetToken.mock.invocationCallOrder[0] as number,
    );
    await expect(AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY)).resolves.toBe(
      "ExponentPushToken[device-1]",
    );

    platform.restore();
  });

  it("returns denied without a token request when the OS says no", async () => {
    mockedGetPermissions.mockResolvedValue(permission(false));
    mockedRequestPermissions.mockResolvedValue(permission(false));

    const result = await registerForPush();

    expect(result).toEqual({ status: "denied", reason: "permission" });
    expect(mockedGetToken).not.toHaveBeenCalled();
    expect(mockedRegister).not.toHaveBeenCalled();
  });

  it("treats a missing project id as unavailable, not an error", async () => {
    (Constants as unknown as { expoConfig: unknown }).expoConfig = { extra: {} };
    mockedGetPermissions.mockResolvedValue(permission(true));

    expect(resolveExpoProjectId()).toBeNull();
    const result = await registerForPush();

    expect(result).toEqual({ status: "unavailable", reason: "missing-project-id" });
    expect(mockedGetToken).not.toHaveBeenCalled();
    expect(mockedRegister).not.toHaveBeenCalled();
  });

  it("degrades to error when Expo cannot issue a token", async () => {
    mockedGetPermissions.mockResolvedValue(permission(true));
    mockedGetToken.mockRejectedValue(new Error("offline"));

    const result = await registerForPush();

    expect(result).toEqual({ status: "error", reason: "token-request" });
    expect(mockedRegister).not.toHaveBeenCalled();
  });
});

describe("sign-out unregisters the device", () => {
  it("DELETEs the stored token and clears the local record", async () => {
    await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, "ExponentPushToken[device-1]");
    mockedUnregister.mockResolvedValue({ message: "Push token removed.", deleted: 1 });

    await unregisterForPush();

    expect(mockedUnregister).toHaveBeenCalledWith("ExponentPushToken[device-1]");
    await expect(AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY)).resolves.toBeNull();
  });

  it("is a no-op when this device never registered", async () => {
    await unregisterForPush();
    expect(mockedUnregister).not.toHaveBeenCalled();
  });
});

describe("permission interpretation", () => {
  it("accepts provisional iOS authorization", () => {
    const provisional = {
      status: "granted",
      granted: true,
      canAskAgain: true,
      expires: "never",
      ios: { status: 3 },
    } as Notifications.NotificationPermissionsStatus;

    expect(isPermissionGranted(provisional)).toBe(true);
  });
});
