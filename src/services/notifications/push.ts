/**
 * Expo push registration and notification routing.
 *
 * The inbox is the source of truth (ADR-008): a push is a courtesy ping. Every
 * network call here is best-effort and therefore returns a status instead of
 * throwing — a denied permission or an offline token request must leave the
 * inbox fully usable, which is the card's "inbox-only" degrade.
 *
 * Native rules this file encodes (SDK 58):
 *  - Android 13 will not show the permission prompt until a channel exists, so
 *    the channel is created before `getExpoPushTokenAsync`.
 *  - `getExpoPushTokenAsync` needs an Expo project id. EAS injects it at build
 *    time; local dev builds must set `extra.eas.projectId`. Without it push is
 *    unavailable, never a crash.
 *  - iOS permission is more granular than `status`: provisional/ephemeral also
 *    count as authorized.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import Constants from "expo-constants";
import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

import type { ExpoPushPlatform, PushNotificationData } from "@bashgino/types";

import * as api from "@/services/api/endpoints";

export const NOTIFICATION_CHANNEL_ID = "default";
export const PUSH_TOKEN_STORAGE_KEY = "bashgino.expo_push_token";

export type PushRegistrationStatus = "granted" | "denied" | "unavailable" | "error";

export type PushUnavailableReason =
  | "platform"
  | "permission"
  | "missing-project-id"
  | "token-request"
  | "registration";

export interface PushRegistrationResult {
  status: PushRegistrationStatus;
  token?: string;
  reason?: PushUnavailableReason;
}

let handlerConfigured = false;

/**
 * SDK 58 re-exports these enums through `export *`, which this repo's ESLint
 * import resolver does not follow. The values are the native enums' own:
 * `AndroidImportance.DEFAULT = 3`; iOS 2/3/4 = authorized/provisional/ephemeral.
 */
const ANDROID_IMPORTANCE_DEFAULT = 3;
const IOS_AUTHORIZED = 2;
const IOS_PROVISIONAL = 3;
const IOS_EPHEMERAL = 4;

/** Settings must exist before a notification is presented in the foreground. */
export function configureNotificationHandler(): void {
  if (handlerConfigured || Platform.OS === "web") return;
  handlerConfigured = true;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        // The inbox already carries the same story; a foreground push must not
        // interrupt a set in progress with a sound or a badge.
        shouldPlaySound: false,
        shouldSetBadge: false,
      }),
    });
  } catch {
    // Expo Go / a dev client built before this module existed: the inbox still
    // works, there just is no foreground presentation.
    handlerConfigured = false;
  }
}

/** The channel is what makes Android 13 show its permission prompt. */
async function ensureAndroidChannel(): Promise<void> {
  if (Platform.OS !== "android") return;
  await Notifications.setNotificationChannelAsync(NOTIFICATION_CHANNEL_ID, {
    name: "اعلان‌های باشگینو",
    description: "به‌روزرسانی برنامه‌ها، بازخورد مربی و وضعیت اشتراک",
    importance: ANDROID_IMPORTANCE_DEFAULT,
    vibrationPattern: [0, 250, 250, 250],
    lightColor: "#B91C1C",
  });
}

/**
 * iOS exposes provisional/ephemeral authorization that the root `status` can
 * flatten to `undetermined`; the inbox must accept those as "allowed".
 */
export function isPermissionGranted(
  permissions: Notifications.NotificationPermissionsStatus,
): boolean {
  if (Platform.OS === "ios" && permissions.ios) {
    const { status } = permissions.ios;
    return (
      status === IOS_AUTHORIZED ||
      status === IOS_PROVISIONAL ||
      status === IOS_EPHEMERAL
    );
  }
  return permissions.granted || permissions.status === "granted";
}

/** EAS sets the id in the build manifest; app config can set it explicitly. */
export function resolveExpoProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as
    | { eas?: { projectId?: unknown } }
    | undefined;
  const configured = extra?.eas?.projectId;
  const candidate =
    typeof configured === "string" ? configured : Constants.easConfig?.projectId;
  const value = typeof candidate === "string" ? candidate.trim() : "";
  return value || null;
}

let inFlight: Promise<PushRegistrationResult> | null = null;

/**
 * Ask for permission, obtain this device's Expo token and upsert it.
 *
 * Concurrent callers share one run: a re-render while the permission sheet is
 * open must not start a second token request.
 */
export function registerForPush(): Promise<PushRegistrationResult> {
  if (inFlight) return inFlight;
  inFlight = doRegister().finally(() => {
    inFlight = null;
  });
  return inFlight;
}

async function doRegister(): Promise<PushRegistrationResult> {
  if (Platform.OS !== "android" && Platform.OS !== "ios") {
    return { status: "unavailable", reason: "platform" };
  }

  try {
    await ensureAndroidChannel();

    let permissions = await Notifications.getPermissionsAsync();
    if (!isPermissionGranted(permissions)) {
      permissions = await Notifications.requestPermissionsAsync();
    }
    if (!isPermissionGranted(permissions)) {
      return { status: "denied", reason: "permission" };
    }

    const projectId = resolveExpoProjectId();
    if (!projectId) {
      // A local/dev build without an EAS project id can still show the inbox;
      // it cannot obtain a push token. Do not surface an error dialog for it.
      return { status: "unavailable", reason: "missing-project-id" };
    }

    let token: string;
    try {
      token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    } catch {
      return { status: "error", reason: "token-request" };
    }
    if (!token) return { status: "error", reason: "token-request" };

    try {
      await api.registerExpoPushToken({
        token,
        platform: Platform.OS as ExpoPushPlatform,
        device_name: (Constants.deviceName ?? "").slice(0, 120),
      });
    } catch {
      return { status: "error", reason: "registration" };
    }

    await AsyncStorage.setItem(PUSH_TOKEN_STORAGE_KEY, token).catch(() => undefined);
    return { status: "granted", token };
  } catch {
    return { status: "error", reason: "registration" };
  }
}

/**
 * Remove this device's token on sign-out, before the auth tokens are cleared.
 *
 * A failed DELETE must never block logout. The local record is removed either
 * way so the next session starts clean; the server's row is then moved by the
 * next login's upsert (token is unique).
 */
export async function unregisterForPush(): Promise<void> {
  try {
    const token = await AsyncStorage.getItem(PUSH_TOKEN_STORAGE_KEY);
    if (!token) return;
    await api.unregisterExpoPushToken(token);
  } catch {
    // Best effort by contract.
  } finally {
    await AsyncStorage.removeItem(PUSH_TOKEN_STORAGE_KEY).catch(() => undefined);
  }
}

function asPushData(raw: unknown): PushNotificationData {
  if (!raw || typeof raw !== "object") return {};
  const record = raw as Record<string, unknown>;
  return {
    url: typeof record.url === "string" ? record.url : undefined,
    type: typeof record.type === "string" ? record.type : undefined,
    notification_id:
      typeof record.notification_id === "string" ? record.notification_id : undefined,
  };
}

export interface NotificationBridgeHandlers {
  /** A notification arrived while the app is open. */
  onNotification?: (data: PushNotificationData) => void;
  /** The user tapped a notification (foreground or background). */
  onResponse?: (data: PushNotificationData) => void;
}

/** Wire the two native listeners; the returned cleanup removes both. */
export function attachNotificationListeners(handlers: NotificationBridgeHandlers): () => void {
  try {
    const received = Notifications.addNotificationReceivedListener((notification) => {
      handlers.onNotification?.(asPushData(notification.request.content.data));
    });
    const responded = Notifications.addNotificationResponseReceivedListener((response) => {
      handlers.onResponse?.(asPushData(response.notification.request.content.data));
    });
    return () => {
      received.remove();
      responded.remove();
    };
  } catch {
    // Native module unavailable (Expo Go on Android, stale dev client).
    return () => undefined;
  }
}

/**
 * A cold start from a tapped notification is not delivered to the response
 * listener that mounts afterwards; read and clear the native slot once the
 * authenticated shell exists.
 */
export function readColdStartNotification(): PushNotificationData | null {
  try {
    const response = Notifications.getLastNotificationResponse();
    if (!response) return null;
    const data = asPushData(response.notification.request.content.data);
    Notifications.clearLastNotificationResponse();
    return data;
  } catch {
    return null;
  }
}
