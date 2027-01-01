/**
 * Update gate rules, transport headers, caching and the 426 interception
 * (ADR-020). The policy is a server-owned decision, so everything here is
 * asserted against the payload shapes the API actually sends.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import { Platform } from "react-native";

import { ApiError, apiRequest, setUpdateRequiredHandler } from "@/services/api/client";
import { getAppConfig } from "@/services/api/endpoints";
import {
  evaluateAppVersion,
  normalizeAppConfig,
  parseSemver,
  policyVersionCode,
  versionCodeFromName,
  DEFAULT_MESSAGES,
  DEFAULT_STORE_LINKS,
  type AppReleasePolicy,
} from "@/services/appUpdate/policy";
import {
  CONFIG_CACHE_KEY,
  DISMISSED_CODE_KEY,
  dismissVersionCode,
  fetchAppConfig,
  openStoreLink,
  readCachedAppConfig,
  readDismissedVersionCode,
} from "@/services/appUpdate/service";
import { appVersionHeaders } from "@/services/appUpdate/version";
import { useAppUpdate } from "@/store/appUpdate";

jest.mock("expo-application", () => ({
  nativeApplicationVersion: "1.0.0",
  nativeBuildVersion: "10000",
}));

jest.mock("expo-linking", () => ({
  openURL: jest.fn(async () => true),
  canOpenURL: jest.fn(async () => true),
}));

jest.mock("@/services/api/endpoints", () => ({
  getAppConfig: jest.fn(),
}));

const mockGetAppConfig = getAppConfig as jest.Mock;
const mockOpenURL = Linking.openURL as jest.Mock;

function policy(overrides: Partial<AppReleasePolicy> = {}): AppReleasePolicy {
  return {
    platform: "android",
    minSupportedVersion: "1.0.0",
    minSupportedVersionCode: 10000,
    latestVersion: "1.2.0",
    latestVersionCode: 10200,
    messageFa: "برای ادامه باید برنامه را به‌روزرسانی کنید.",
    messageEn: "Update required to continue.",
    ...overrides,
  };
}

const CONFIG_PAYLOAD = {
  platform: "android",
  policy: {
    min_supported_version: "1.2.0",
    min_supported_version_code: 10200,
    latest_version: "1.4.0",
    latest_version_code: 10400,
    message_fa: "نسخه جدید الزامی است.",
    message_en: "A new build is required.",
  },
  store_links: {
    bazaar: { deep_link: "bazaar://details?id=com.bashgino.app", web: "https://cafebazaar.ir/app/com.bashgino.app" },
    myket: { deep_link: "myket://details?id=com.bashgino.app", web: "https://myket.ir/app/com.bashgino.app" },
    download: { url: "https://bashgino.ir/download/android" },
  },
};

describe("version comparison", () => {
  it("parses semver with or without a v prefix", () => {
    expect(parseSemver("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseSemver("2.0")).toEqual([2, 0, 0]);
    expect(parseSemver("nightly")).toBeNull();
  });

  it("derives the release workflow's versionCode from the tag", () => {
    expect(versionCodeFromName("v1.2.0")).toBe(10200);
    expect(versionCodeFromName("1.4.7")).toBe(10407);
  });
});

describe("evaluateAppVersion", () => {
  const installed = (version: string, versionCode: number) => ({ version, versionCode });

  it("stays ok without a policy or with a zero floor", () => {
    expect(evaluateAppVersion(installed("1.0.0", 10000), null)).toBe("ok");
    expect(
      evaluateAppVersion(
        installed("1.0.0", 10000),
        policy({ minSupportedVersion: "0.0.0", minSupportedVersionCode: 0, latestVersion: "1.0.0", latestVersionCode: 0 }),
      ),
    ).toBe("ok");
  });

  it("blocks a build below the floor", () => {
    expect(evaluateAppVersion(installed("1.0.0", 10000), policy({ minSupportedVersion: "1.2.0", minSupportedVersionCode: 10200 }))).toBe(
      "blocked",
    );
  });

  it("prefers versionCode over semver when both sides carry one", () => {
    // Semver looks older, but the install's code (10200) is above the floor's
    // code (10100): the code is authoritative, so it is not blocked.
    const serverPolicy = policy({
      minSupportedVersion: "2.0.0",
      minSupportedVersionCode: 10100,
      latestVersion: "1.2.0",
      latestVersionCode: 10200,
    });
    expect(evaluateAppVersion(installed("1.0.0", 10200), serverPolicy)).toBe("ok");
  });

  it("falls back to semver when a code is missing", () => {
    const serverPolicy = policy({
      minSupportedVersion: "1.2.0",
      minSupportedVersionCode: 0,
      latestVersion: "1.4.0",
      latestVersionCode: 0,
    });
    expect(evaluateAppVersion(installed("1.0.0", 10000), serverPolicy)).toBe("blocked");
    expect(evaluateAppVersion(installed("1.3.0", 0), serverPolicy)).toBe("available");
  });

  it("marks a build between floor and latest as available, and the latest as ok", () => {
    expect(evaluateAppVersion(installed("1.1.0", 10100), policy())).toBe("available");
    expect(evaluateAppVersion(installed("1.2.0", 10200), policy())).toBe("ok");
  });

  it("identifies the banner dismissal by versionCode, else by semver", () => {
    expect(policyVersionCode(policy())).toBe(10200);
    expect(policyVersionCode(policy({ latestVersionCode: 0, latestVersion: "1.2.3" }))).toBe(10203);
    expect(policyVersionCode(null)).toBe(0);
  });
});

describe("normalizeAppConfig", () => {
  it("maps the config endpoint payload into camelCase with defaults", () => {
    const config = normalizeAppConfig(CONFIG_PAYLOAD);
    expect(config?.policy).toMatchObject({
      minSupportedVersion: "1.2.0",
      minSupportedVersionCode: 10200,
      latestVersion: "1.4.0",
      latestVersionCode: 10400,
      messageFa: "نسخه جدید الزامی است.",
    });
    expect(config?.storeLinks.download.web).toBe("https://bashgino.ir/download/android");
    expect(config?.storeLinks.bazaar.deepLink).toContain("bazaar://");
  });

  it("fills store links the server left out with the package defaults", () => {
    const config = normalizeAppConfig({
      platform: "android",
      policy: { min_supported_version: "1.0.0", min_supported_version_code: 10000 },
    });
    expect(config?.storeLinks).toEqual(DEFAULT_STORE_LINKS);
    expect(config?.policy?.latestVersion).toBe("1.0.0");
    expect(config?.policy?.messageFa).toBe(DEFAULT_MESSAGES.fa);
  });

  it("reads the 426 envelope shape", () => {
    const config = normalizeAppConfig({
      error: {
        code: "APP_UPDATE_REQUIRED",
        message_fa: "به‌روزرسانی لازم است",
        message_en: "Update required",
        min_supported_version: "1.2.0",
        min_supported_version_code: 10200,
        latest_version: "1.2.0",
        latest_version_code: 10200,
        store_links: CONFIG_PAYLOAD.store_links,
      },
    });
    expect(config?.policy?.minSupportedVersionCode).toBe(10200);
    expect(config?.policy?.messageFa).toBe("به‌روزرسانی لازم است");
    expect(config?.storeLinks.myket.web).toBe("https://myket.ir/app/com.bashgino.app");
  });

  it("returns null for payloads with no policy", () => {
    expect(normalizeAppConfig({ platform: "android", policy: null })).toBeNull();
    expect(normalizeAppConfig("nope")).toBeNull();
  });
});

describe("fetchAppConfig", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockGetAppConfig.mockReset();
  });

  it("caches a successful response and reads it back", async () => {
    mockGetAppConfig.mockResolvedValue(CONFIG_PAYLOAD);
    const config = await fetchAppConfig();
    expect(config?.policy?.minSupportedVersionCode).toBe(10200);
    expect(await AsyncStorage.getItem(CONFIG_CACHE_KEY)).toContain("1.2.0");
    expect((await readCachedAppConfig())?.policy?.minSupportedVersionCode).toBe(10200);
  });

  it("fails open to the cached policy when the endpoint is unreachable", async () => {
    await AsyncStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(CONFIG_PAYLOAD));
    mockGetAppConfig.mockRejectedValue(new Error("offline"));
    const config = await fetchAppConfig();
    expect(config?.policy?.minSupportedVersionCode).toBe(10200);
  });

  it("returns null when offline with no cache", async () => {
    mockGetAppConfig.mockRejectedValue(new Error("offline"));
    expect(await fetchAppConfig()).toBeNull();
  });

  it("lets a reachable server lift the gate", async () => {
    await AsyncStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(CONFIG_PAYLOAD));
    mockGetAppConfig.mockResolvedValue({ platform: "android", policy: null, store_links: {} });
    const config = await fetchAppConfig();
    expect(config?.policy).toBeNull();
    expect(await AsyncStorage.getItem(CONFIG_CACHE_KEY)).toBeNull();
  });
});

describe("banner dismissal", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
  });

  it("remembers one dismissal per versionCode", async () => {
    expect(await readDismissedVersionCode()).toBe(0);
    await dismissVersionCode(10200);
    expect(await readDismissedVersionCode()).toBe(10200);
    expect(await AsyncStorage.getItem(DISMISSED_CODE_KEY)).toBe("10200");
  });
});

describe("store link opening", () => {
  beforeEach(() => {
    mockOpenURL.mockReset();
  });

  it("opens the store deep link when it works", async () => {
    mockOpenURL.mockResolvedValue(true);
    const ok = await openStoreLink({ deepLink: "bazaar://details?id=com.bashgino.app", web: "https://cafebazaar.ir/x" });
    expect(ok).toBe(true);
    expect(mockOpenURL).toHaveBeenCalledTimes(1);
    expect(mockOpenURL).toHaveBeenCalledWith("bazaar://details?id=com.bashgino.app");
  });

  it("falls back to https when the store app is not installed", async () => {
    mockOpenURL.mockRejectedValueOnce(new Error("No activity found")).mockResolvedValueOnce(true);
    const ok = await openStoreLink({ deepLink: "bazaar://details?id=com.bashgino.app", web: "https://cafebazaar.ir/x" });
    expect(ok).toBe(true);
    expect(mockOpenURL).toHaveBeenNthCalledWith(2, "https://cafebazaar.ir/x");
  });

  it("opens the direct download link (no deep link)", async () => {
    mockOpenURL.mockResolvedValue(true);
    await openStoreLink(DEFAULT_STORE_LINKS.download);
    expect(mockOpenURL).toHaveBeenCalledWith("https://bashgino.ir/download/android");
  });
});

describe("native version headers", () => {
  it("reports the installed build on every request", () => {
    expect(appVersionHeaders()).toEqual({
      "X-App-Version": "1.0.0",
      "X-App-Version-Code": "10000",
      "X-App-Platform": Platform.OS,
    });
  });

  it("are attached to the outgoing request and 426s reach the update handler", async () => {
    const handler = jest.fn();
    setUpdateRequiredHandler(handler);
    const fetchMock = jest.fn(async () => ({
      ok: false,
      status: 426,
      headers: { get: () => null },
      text: async () =>
        JSON.stringify({
          error: { code: "APP_UPDATE_REQUIRED", message_fa: "به‌روزرسانی لازم است", min_supported_version_code: 10200 },
        }),
    }));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    await expect(apiRequest("/api/v1/clients/")).rejects.toBeInstanceOf(ApiError);

    const [, init] = fetchMock.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(init.headers["X-App-Version"]).toBe("1.0.0");
    expect(init.headers["X-App-Version-Code"]).toBe("10000");
    expect(init.headers["X-App-Platform"]).toBe(Platform.OS);
    expect(handler).toHaveBeenCalledTimes(1);
    expect(handler.mock.calls[0]?.[0]).toMatchObject({ error: { code: "APP_UPDATE_REQUIRED" } });

    setUpdateRequiredHandler(null);
  });
});

describe("useAppUpdate store", () => {
  beforeEach(async () => {
    await AsyncStorage.clear();
    mockGetAppConfig.mockReset();
    useAppUpdate.setState({ status: "idle", config: null, dismissed: false, forced: false });
  });

  it("blocks when the server floor is above the install", async () => {
    mockGetAppConfig.mockResolvedValue(CONFIG_PAYLOAD);
    await useAppUpdate.getState().refresh();
    expect(useAppUpdate.getState().status).toBe("blocked");
    expect(useAppUpdate.getState().config?.policy?.minSupportedVersionCode).toBe(10200);
  });

  it("shows the banner between floor and latest and remembers a dismissal", async () => {
    mockGetAppConfig.mockResolvedValue({
      platform: "android",
      policy: {
        min_supported_version: "1.0.0",
        min_supported_version_code: 10000,
        latest_version: "1.4.0",
        latest_version_code: 10400,
      },
    });
    await useAppUpdate.getState().refresh();
    expect(useAppUpdate.getState().status).toBe("available");
    expect(useAppUpdate.getState().dismissed).toBe(false);

    await useAppUpdate.getState().dismiss();
    expect(useAppUpdate.getState().dismissed).toBe(true);
    expect(await readDismissedVersionCode()).toBe(10400);

    // A later foreground refresh keeps the dismissal.
    await useAppUpdate.getState().refresh();
    expect(useAppUpdate.getState().status).toBe("available");
    expect(useAppUpdate.getState().dismissed).toBe(true);
  });

  it("fails open when the endpoint is unreachable and nothing is cached", async () => {
    mockGetAppConfig.mockRejectedValue(new Error("offline"));
    await useAppUpdate.getState().refresh();
    expect(useAppUpdate.getState().status).toBe("ok");
  });

  it("treats a 426 as a sticky block", async () => {
    useAppUpdate.getState().markUpdateRequired({
      error: { code: "APP_UPDATE_REQUIRED", message_fa: "به‌روزرسانی لازم است", store_links: CONFIG_PAYLOAD.store_links },
    });
    expect(useAppUpdate.getState().status).toBe("blocked");

    // Even a later policy that says "ok" cannot unblock a refused session.
    mockGetAppConfig.mockResolvedValue({ platform: "android", policy: null });
    await useAppUpdate.getState().refresh();
    expect(useAppUpdate.getState().status).toBe("blocked");
  });
});
