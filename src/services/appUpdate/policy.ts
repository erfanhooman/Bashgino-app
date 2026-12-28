/**
 * App release policy — the pure rules behind the update gate.
 *
 * The Django API owns the policy (ADR-020): `min_supported_version` is the
 * hard floor below which the app must block, `latest_version` is the newest
 * advertised build. Nothing here touches the network or storage, so the rules
 * are testable without a device — the same split the web uses for its rules.
 *
 * Mirrors `apps.appconfig.AppPolicy` on the server: `versionCode` is
 * authoritative when both sides carry one, semver is the fallback.
 */

export interface StoreLink {
  /** App-store deep link (`bazaar://…`); null for a plain https link. */
  deepLink: string | null;
  /** https fallback opened when the store app is not installed. */
  web: string | null;
}

export interface StoreLinks {
  bazaar: StoreLink;
  myket: StoreLink;
  download: StoreLink;
}

export interface AppReleasePolicy {
  platform: string;
  minSupportedVersion: string;
  minSupportedVersionCode: number;
  latestVersion: string;
  latestVersionCode: number;
  messageFa: string;
  messageEn: string;
}

export interface AppConfig {
  policy: AppReleasePolicy | null;
  storeLinks: StoreLinks;
}

/** `blocked` = must update, `available` = optional banner, `ok` = up to date. */
export type UpdateStatus = "ok" | "available" | "blocked";

export const PACKAGE_NAME = "com.bashgino.app";

/** Same-origin APK link served by the landing site (302 → latest release). */
export const DEFAULT_DOWNLOAD_URL = "https://bashgino.ir/download/android";

export const DEFAULT_MESSAGES = {
  fa: "نسخه جدید باشگینو منتشر شده است. برای ادامه، برنامه را به‌روزرسانی کنید.",
  en: "A new version of Bashgino is available. Please update the app to continue.",
} as const;

export const DEFAULT_STORE_LINKS: StoreLinks = {
  bazaar: {
    deepLink: `bazaar://details?id=${PACKAGE_NAME}`,
    web: `https://cafebazaar.ir/app/${PACKAGE_NAME}`,
  },
  myket: {
    deepLink: `myket://details?id=${PACKAGE_NAME}`,
    web: `https://myket.ir/app/${PACKAGE_NAME}`,
  },
  download: { deepLink: null, web: DEFAULT_DOWNLOAD_URL },
};

type Semver = [number, number, number];

/** `1.2.3` / `v1.2` / `1` → tuple; anything else → null (never throws). */
export function parseSemver(value: string | null | undefined): Semver | null {
  if (!value) return null;
  const match = /^\s*v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(value));
  if (!match) return null;
  return [Number(match[1] ?? 0), Number(match[2] ?? 0), Number(match[3] ?? 0)];
}

export function compareSemver(a: Semver, b: Semver): number {
  for (let index = 0; index < 3; index += 1) {
    const left = a[index] ?? 0;
    const right = b[index] ?? 0;
    if (left !== right) return left < right ? -1 : 1;
  }
  return 0;
}

/** `v1.2.0` → 10200 — the same formula the release workflow stamps. */
export function versionCodeFromName(value: string | null | undefined): number {
  const parsed = parseSemver(value);
  if (!parsed) return 0;
  return parsed[0] * 10000 + parsed[1] * 100 + parsed[2];
}

function isBelow(installed: { version: string; versionCode: number }, version: string, code: number): boolean {
  // versionCode is authoritative when both sides have one; semver is the
  // fallback (and the only signal when the build has no code, e.g. Expo Go).
  if (code > 0 && installed.versionCode > 0) return installed.versionCode < code;
  const installedSemver = parseSemver(installed.version);
  const targetSemver = parseSemver(version);
  if (!installedSemver || !targetSemver) return false;
  return compareSemver(installedSemver, targetSemver) < 0;
}

/** The floor is "no gate" when the policy is absent or carries no numbers. */
function hasFloor(policy: AppReleasePolicy): boolean {
  if (policy.minSupportedVersionCode > 0) return true;
  const parsed = parseSemver(policy.minSupportedVersion);
  return Boolean(parsed && compareSemver(parsed, [0, 0, 0]) > 0);
}

/**
 * Decide what the app should show.
 *
 * - no policy, or a policy with a zero floor → `ok` (fail open);
 * - installed below the floor → `blocked` (non-dismissible update screen);
 * - installed at/above the floor but below `latest_version` → `available`;
 * - otherwise → `ok`.
 */
export function evaluateAppVersion(
  installed: { version: string; versionCode: number },
  policy: AppReleasePolicy | null | undefined,
): UpdateStatus {
  if (!policy) return "ok";
  if (!hasFloor(policy)) return "ok";
  if (isBelow(installed, policy.minSupportedVersion, policy.minSupportedVersionCode)) return "blocked";
  if (isBelow(installed, policy.latestVersion, policy.latestVersionCode)) return "available";
  return "ok";
}

/** The identity a dismissal is remembered against (`versionCode`, else semver). */
export function policyVersionCode(policy: AppReleasePolicy | null | undefined): number {
  if (!policy) return 0;
  if (policy.latestVersionCode > 0) return policy.latestVersionCode;
  const floor = versionCodeFromName(policy.latestVersion);
  return floor > 0 ? floor : versionCodeFromName(policy.minSupportedVersion);
}

// ── Payload normalisation ───────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : null;
}

function asString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function asCode(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number.parseInt(String(value ?? ""), 10);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

function toStoreLink(value: unknown): StoreLink | null {
  const record = asRecord(value);
  if (!record) return null;
  const deepLink = asString(record.deep_link) || asString(record.deepLink) || null;
  const web = asString(record.web) || asString(record.web_url) || asString(record.url) || null;
  if (!deepLink && !web) return null;
  return { deepLink, web };
}

function toStoreLinks(value: unknown): StoreLinks {
  const record = asRecord(value);
  const bazaar = toStoreLink(record?.bazaar) ?? DEFAULT_STORE_LINKS.bazaar;
  const myket = toStoreLink(record?.myket) ?? DEFAULT_STORE_LINKS.myket;
  const download = toStoreLink(record?.download) ?? DEFAULT_STORE_LINKS.download;
  return { bazaar, myket, download };
}

function toPolicy(source: Record<string, unknown>, platform: string): AppReleasePolicy | null {
  const minSupportedVersion = asString(source.min_supported_version) || asString(source.minSupportedVersion);
  const minSupportedVersionCode = asCode(source.min_supported_version_code ?? source.minSupportedVersionCode);
  const latestVersion = asString(source.latest_version) || asString(source.latestVersion);
  const latestVersionCode = asCode(source.latest_version_code ?? source.latestVersionCode);
  const active = source.is_active === undefined ? true : Boolean(source.is_active);

  if (!active) return null;
  if (!minSupportedVersion && !minSupportedVersionCode && !latestVersion && !latestVersionCode) return null;

  return {
    platform: asString(source.platform) || platform,
    minSupportedVersion: minSupportedVersion || "0.0.0",
    minSupportedVersionCode,
    latestVersion: latestVersion || minSupportedVersion || "0.0.0",
    latestVersionCode,
    messageFa: asString(source.message_fa) || asString(source.messageFa) || DEFAULT_MESSAGES.fa,
    messageEn: asString(source.message_en) || asString(source.messageEn) || DEFAULT_MESSAGES.en,
  };
}

/**
 * Normalise both shapes the client can receive:
 *
 * - `GET /app/config/` → `{platform, policy, store_links}`;
 * - a `426 APP_UPDATE_REQUIRED` envelope → `{error: {code, min_supported_version…, store_links}}`.
 *
 * Returns null when the payload carries no usable policy and no links.
 */
export function normalizeAppConfig(raw: unknown, platform = "android"): AppConfig | null {
  const record = asRecord(raw);
  if (!record) return null;

  const errorEnvelope = asRecord(record.error);
  const policySource = errorEnvelope ?? asRecord(record.policy) ?? record;
  const policy = toPolicy(policySource, asString(record.platform) || platform);
  const storeLinks = toStoreLinks(record.store_links ?? policySource.store_links);

  if (!policy) {
    // A 426 without field detail still blocks (the server said so) with the
    // default copy and links.
    if (errorEnvelope && asString(errorEnvelope.code) === "APP_UPDATE_REQUIRED") {
      return { policy: null, storeLinks };
    }
    return null;
  }
  return { policy, storeLinks };
}

/** True when an `{error:{code}}` body says the build is below the floor. */
export function isUpdateRequiredError(body: unknown): boolean {
  const error = asRecord(asRecord(body)?.error);
  return asString(error?.code) === "APP_UPDATE_REQUIRED";
}
