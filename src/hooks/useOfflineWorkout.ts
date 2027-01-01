import { useEffect, useState } from "react";

import { useTodayWorkout, useWorkoutDay, useWorkoutSchedule } from "@/hooks/queries";
import {
  hasPendingWorkoutForDay,
  subscribeWorkoutOutbox,
} from "@/services/offline/outbox";
import {
  isOfflinePackStale,
  readOfflinePack,
  subscribeOfflinePack,
  type OfflinePackDocument,
} from "@/services/offline/pack";

interface PackState {
  orgId: string | null;
  loaded: boolean;
  pack: OfflinePackDocument | null;
}

/**
 * The stored pack for one workspace.
 *
 * State is tagged with the org id so a space switch never renders the previous
 * workspace's pack for a frame while the new read is in flight. Subscribing to
 * the pack emitter lets a background reconnect replace the document under an
 * already-mounted offline screen.
 */
export function useOfflinePack(orgId: string | null): {
  pack: OfflinePackDocument | null;
  loaded: boolean;
} {
  const [state, setState] = useState<PackState>({
    orgId: null,
    loaded: false,
    pack: null,
  });

  useEffect(() => {
    if (!orgId) return;
    let alive = true;

    const unsubscribe = subscribeOfflinePack(orgId, (pack) => {
      if (alive) setState({ orgId, loaded: true, pack });
    });
    void readOfflinePack(orgId).then((pack) => {
      if (alive) setState({ orgId, loaded: true, pack });
    });

    return () => {
      alive = false;
      unsubscribe();
    };
  }, [orgId]);

  // Derived, not stored: a different workspace is empty until its own read
  // lands, so the previous account's pack is never rendered for a frame.
  const current: PackState =
    state.orgId === orgId
      ? state
      : { orgId, loaded: !orgId, pack: null };
  return { pack: current.pack, loaded: current.loaded };
}

/**
 * `useWorkoutDay` with an offline read-through.
 *
 * The live query always wins when it has data. When it has none — paused
 * offline, still loading, or failed after retries — the day stored in the pack
 * is returned instead, together with the metadata the screens use for the
 * offline badge, the last-synced line and the stale banner. That is what turns
 * "ErrorState" from a dead end into a usable prescription.
 */
export function useOfflineWorkoutDay(
  orgId: string | null,
  dayId: string | undefined,
  date?: string,
) {
  const query = useWorkoutDay(orgId, dayId, date);
  const { pack, loaded } = useOfflinePack(orgId);
  const fallback = dayId ? pack?.days[dayId] ?? null : null;

  return {
    ...query,
    data: query.data ?? fallback ?? undefined,
    pack,
    packLoaded: loaded,
    isOfflineFallback: !query.data && Boolean(fallback),
    packStale: pack ? isOfflinePackStale(pack) : false,
  };
}

/**
 * The workout hub's two queries with the same read-through: today's session and
 * the 21-day calendar are already in the pack, so an app opened in a basement
 * shows the same list it showed online. Without this the hub would claim there
 * is no session whenever the radio is off.
 */
export function useOfflineWorkoutHub(orgId: string | null, date: string) {
  const todayQuery = useTodayWorkout(orgId, date);
  const scheduleQuery = useWorkoutSchedule(orgId);
  const { pack, loaded } = useOfflinePack(orgId);

  return {
    today: { ...todayQuery, data: todayQuery.data ?? pack?.today ?? undefined },
    schedule: { ...scheduleQuery, data: scheduleQuery.data ?? pack?.schedule ?? undefined },
    pack,
    packLoaded: loaded,
    isOfflineFallback:
      (!todayQuery.data && Boolean(pack?.today)) ||
      (!scheduleQuery.data && Boolean(pack?.schedule)),
    packStale: pack ? isOfflinePackStale(pack) : false,
  };
}

/**
 * True while a buffered submission for this plan day is waiting in the outbox.
 *
 * The overview must not offer "شروع جلسه" for a workout the trainee already
 * finished offline — that would create a second session under a new UUID the
 * backend cannot deduplicate. The subscription clears the flag as soon as the
 * queue drains.
 */
export function usePendingWorkout(
  orgId: string | null,
  dayId: string | undefined,
): boolean {
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!orgId || !dayId) return;
    let alive = true;
    const refresh = () => {
      void hasPendingWorkoutForDay(orgId, dayId).then((found) => {
        if (alive) setPending(found);
      });
    };
    refresh();
    const unsubscribe = subscribeWorkoutOutbox(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, [orgId, dayId]);

  return pending;
}
