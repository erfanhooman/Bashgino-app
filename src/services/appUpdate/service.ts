/**
 * Release-policy I/O: fetch, cache, dismissal and store-link opening.
 *
 * Failure policy (ADR-020): the endpoint being unreachable must never lock a
 * working install out of the app. A failed fetch falls back to the last cached
 * policy; with no cache the app is treated as up to date and the check retries
 * on the next foreground.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";

import { getAppConfig } from "@/services/api/endpoints";

import {
  DEFAULT_STORE_LINKS,
  normalizeAppConfig,
  type AppConfig,
  type StoreLink,
  type StoreLinks,
} from "./policy";

export const CONFIG_CACHE_KEY = "bashgino.app_update.config.v1";
export const DISMISSED_CODE_KEY = "bashgino.app_update.dismissed_code.v1";

/** Last good policy, read synchronously-ish at boot (AsyncStorage is async). */
export async function readCachedAppConfig(): Promise<AppConfig | null> {
  try {
    const raw = await AsyncStorage.getItem(CONFIG_CACHE_KEY);
    return raw ? normalizeAppConfig(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

/**
 * Fetch the live policy and cache it.
 *
 * A reachable server that says "no policy" wins over a stale cache (the gate
 * can be lifted without releasing an app); an unreachable server falls back to
 * the cache.
 */
export async function fetchAppConfig(): Promise<AppConfig | null> {
  let raw: unknown;
  try {
    raw = await getAppConfig();
  } catch {
    return readCachedAppConfig();
  }

  const config = normalizeAppConfig(raw);
  if (!config) {
    await AsyncStorage.removeItem(CONFIG_CACHE_KEY).catch(() => undefined);
    // A reachable server with no policy row means "no gate" — never let a stale
    // cached block survive a policy that was lifted.
    return { policy: null, storeLinks: DEFAULT_STORE_LINKS };
  }
  await AsyncStorage.setItem(CONFIG_CACHE_KEY, JSON.stringify(raw)).catch(() => undefined);
  return config;
}

export async function readDismissedVersionCode(): Promise<number> {
  try {
    const raw = await AsyncStorage.getItem(DISMISSED_CODE_KEY);
    const parsed = raw ? Number.parseInt(raw, 10) : 0;
    return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
  } catch {
    return 0;
  }
}

export async function dismissVersionCode(code: number): Promise<void> {
  await AsyncStorage.setItem(DISMISSED_CODE_KEY, String(code)).catch(() => undefined);
}

/**
 * Open a store/deep link, falling back to its https page.
 *
 * `openURL` is tried directly rather than guarded by `canOpenURL`: on Android
 * 11+ package visibility hides other apps' scheme handlers unless the manifest
 * declares `<queries>`, so `canOpenURL` answers false for Cafe Bazaar even when
 * it is installed. A missing activity rejects the promise — that is the moment
 * to fall back.
 */
export async function openStoreLink(link: StoreLink): Promise<boolean> {
  if (link.deepLink) {
    try {
      await Linking.openURL(link.deepLink);
      return true;
    } catch {
      // Store app not installed (or refused the scheme): use the https page.
    }
  }
  if (link.web) {
    try {
      await Linking.openURL(link.web);
      return true;
    } catch {
      return false;
    }
  }
  return false;
}

export function openUpdateChannel(channel: keyof StoreLinks, links: StoreLinks): Promise<boolean> {
  return openStoreLink(links[channel]);
}
