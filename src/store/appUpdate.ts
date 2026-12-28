/**
 * App update state: what the gate should show right now.
 *
 * One store, because three things feed the same decision — the boot/foreground
 * policy fetch, a `426 APP_UPDATE_REQUIRED` response from any API call, and the
 * user dismissing the optional banner. `blocked` set by a 426 is sticky for the
 * life of the process: once the server has refused a request, browsing further
 * is not an option.
 */
import { create } from "zustand";

import { setUpdateRequiredHandler } from "@/services/api/client";
import {
  evaluateAppVersion,
  normalizeAppConfig,
  policyVersionCode,
  type AppConfig,
} from "@/services/appUpdate/policy";
import {
  dismissVersionCode,
  fetchAppConfig,
  readCachedAppConfig,
  readDismissedVersionCode,
} from "@/services/appUpdate/service";
import { installedAppVersion } from "@/services/appUpdate/version";

export type AppUpdateStatus = "idle" | "loading" | "ok" | "available" | "blocked";

interface AppUpdateState {
  status: AppUpdateStatus;
  config: AppConfig | null;
  /** The optional banner was dismissed for this `versionCode`. */
  dismissed: boolean;
  /** A 426 already forced the block — a later refresh must not clear it. */
  forced: boolean;
  refresh: () => Promise<void>;
  dismiss: () => Promise<void>;
  markUpdateRequired: (payload?: unknown) => void;
}

async function applyConfig(
  config: AppConfig,
  set: (partial: Partial<AppUpdateState>) => void,
  get: () => AppUpdateState,
): Promise<void> {
  const installed = installedAppVersion();
  const status = evaluateAppVersion(installed, config.policy);
  let dismissed = false;
  if (status === "available") {
    const code = policyVersionCode(config.policy);
    const dismissedCode = await readDismissedVersionCode();
    dismissed = code > 0 && dismissedCode === code;
  }
  if (get().forced) return;
  set({ config, status, dismissed });
}

export const useAppUpdate = create<AppUpdateState>((set, get) => ({
  status: "idle",
  config: null,
  dismissed: false,
  forced: false,

  /**
   * Boot + foreground check.
   *
   * The cached policy is applied first (fast, works offline), then the live
   * policy replaces it. A failed fetch keeps the cache; no cache at all means
   * the app renders normally (fail open) and the next foreground retries.
   */
  refresh: async () => {
    if (get().forced) return;

    const cached = await readCachedAppConfig();
    if (cached) {
      await applyConfig(cached, set, get);
    } else if (get().status === "idle") {
      set({ status: "loading" });
    }

    const fresh = await fetchAppConfig();
    if (get().forced) return;
    if (fresh) {
      await applyConfig(fresh, set, get);
      return;
    }
    if (!cached) set({ status: "ok" });
  },

  dismiss: async () => {
    const code = policyVersionCode(get().config?.policy);
    if (code > 0) await dismissVersionCode(code);
    set({ dismissed: true });
  },

  markUpdateRequired: (payload) => {
    const config = normalizeAppConfig(payload) ?? get().config;
    set({ status: "blocked", forced: true, config });
  },
}));

// Any 426 from the API client forces the blocking screen, even when the policy
// endpoint itself was unreachable or cached.
setUpdateRequiredHandler((body) => {
  useAppUpdate.getState().markUpdateRequired(body);
});
