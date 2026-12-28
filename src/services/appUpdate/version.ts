/**
 * Installed app version and the headers that report it.
 *
 * The server gate (`AppVersionGateMiddleware`) identifies a native client by
 * `X-App-Platform` and compares `X-App-Version-Code` (authoritative) with the
 * release policy. Without these headers every request looks like the web PWA
 * and is never gated — so they ride on every request, including token refresh.
 *
 * `expo-application` reads the values baked into the native binary
 * (`versionName` / `versionCode`); `expo-constants` is the fallback for
 * development builds and Expo Go, where the native values can be null.
 */
import * as Application from "expo-application";
import Constants from "expo-constants";
import { Platform } from "react-native";

export interface InstalledAppVersion {
  /** `versionName`, e.g. `1.2.0`. */
  version: string;
  /** `versionCode`, e.g. `10200`; 0 when the runtime cannot tell. */
  versionCode: number;
  /** `android` / `ios` / `web` — lower-case, matches the server policy row. */
  platform: string;
}

function toVersionCode(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

export function installedAppVersion(): InstalledAppVersion {
  const expoConfig = Constants.expoConfig;
  const version = Application.nativeApplicationVersion ?? expoConfig?.version ?? "0.0.0";
  const configCode = Platform.OS === "android" ? expoConfig?.android?.versionCode : expoConfig?.ios?.buildNumber;
  const versionCode = toVersionCode(Application.nativeBuildVersion ?? configCode);
  return { version, versionCode, platform: Platform.OS };
}

export function appVersionHeaders(installed: InstalledAppVersion = installedAppVersion()): Record<string, string> {
  return {
    "X-App-Version": installed.version,
    "X-App-Version-Code": String(installed.versionCode),
    "X-App-Platform": installed.platform,
  };
}
