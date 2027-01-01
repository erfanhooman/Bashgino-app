import { useEffect, useState } from "react";
import { AppState } from "react-native";

import { useSnackbar } from "@/components/ui/overlay";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { invalidatePlanQueries, invalidateSessionHistory } from "@/services/query";
import { OFFLINE_SAVE_MESSAGE, OFFLINE_SYNCED_MESSAGE } from "@/services/offline/copy";
import { flushWorkoutOutbox } from "@/services/offline/outbox";
import { syncOfflinePack } from "@/services/offline/pack";
import { useOrgId, useRole, useSession } from "@/store/session";

/**
 * The one place that reacts to "we are back online".
 *
 * Order matters: drain buffered workouts before refreshing the pack. A finished
 * session is user data; the pack is a cache. If the queue cannot drain because
 * the radio is already gone again, the trainee sees the same exact offline
 * sentence the submit guard shows — never a "failed" state and never silence.
 *
 * Mounted inside the snackbar provider in the root layout, so a flush started
 * from any screen can surface its result.
 */
export function OfflineSyncBridge() {
  const online = useOnlineStatus();
  const status = useSession((state) => state.status);
  const orgId = useOrgId();
  const role = useRole();
  const { show } = useSnackbar();
  const [foregroundTick, setForegroundTick] = useState(0);

  // Returning from the background is the other moment the prescription may have
  // changed while the phone was in a locker; the AppState refresh in the query
  // layer covers the screens, this covers the pack.
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") setForegroundTick((tick) => tick + 1);
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (!online || status !== "authenticated" || !orgId) return;

    let cancelled = false;
    void (async () => {
      try {
        const result = await flushWorkoutOutbox();
        if (cancelled) return;
        if (result.synced > 0) {
          show(OFFLINE_SYNCED_MESSAGE, "success");
          void invalidatePlanQueries();
          // A flushed manual duration is a new history row: an open history
          // screen must reflect it now, not after its staleTime.
          void invalidateSessionHistory(orgId);
        } else if (result.offline && result.pending > 0) {
          show(OFFLINE_SAVE_MESSAGE, "error");
        }
      } catch {
        // A storage failure must not look like a successful sync.
        if (!cancelled) show(OFFLINE_SAVE_MESSAGE, "error");
      }

      if (cancelled || role !== "CLIENT") return;
      try {
        // Rebuild the pack on every reconnect. A revision change replaces it
        // and invalidates the plan queries inside `syncOfflinePack`.
        await syncOfflinePack(orgId);
      } catch {
        // The previous pack stays valid until its TTL; an offline user is not
        // made worse by a failed refresh.
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [online, status, orgId, role, show, foregroundTick]);

  return null;
}
