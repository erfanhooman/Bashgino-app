/**
 * Offline workout pack (card #46).
 *
 * The pack is a plain JSON snapshot of the trainee's active plan — a 21-day
 * schedule, today, every day's full prescription, the localised exercise names
 * and the artwork *URLs* (metadata, never image bytes). It lives in
 * AsyncStorage under a namespaced key that carries the whole identity:
 *
 *   bashgino_offline_pack_v1:<orgId>:<clientProfileId>:<planId>:<revision>:<fetchedAt>
 *
 * Including revision and fetchedAt in the key is deliberate: a refresh writes a
 * new key, so a half-written old snapshot can never masquerade as the current
 * one, and the reader picks the newest valid key for the workspace. The key is
 * per user *and* per profile, so two accounts sharing a phone cannot read each
 * other's pack; logout/space-switch deletes them all.
 *
 * Freshness is a hard gate, not a hint:
 * - the pack is stamped with the plan's server revision and the client fetch
 *   time;
 * - a reconnect rebuilds it and compares revisions;
 * - a different revision replaces the pack and invalidates every plan query, so
 *   the next render comes from the API, not from the old snapshot;
 * - after 7 days the pack is deleted; after 24 hours it is shown with a stale
 *   banner and the exact last-sync time.
 *
 * Quota: the serialized text is capped at 200 KB. If artwork URLs alone push it
 * over, they are dropped (the stage already renders a placeholder); if the
 * prescription text still does not fit, the write is refused rather than
 * filling the shared device's storage.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

import { PLAN_SCHEDULE_WINDOW_DAYS } from "@bashgino/domain";
import type {
  PlanSummary,
  TodayWorkout,
  TrainingPlan,
  WorkoutDayDetail,
  WorkoutSchedule,
} from "@bashgino/types";

import * as api from "@/services/api/endpoints";
import { resolveMediaUrl } from "@/services/api/media";
import { invalidatePlanQueries } from "@/services/query";

export const OFFLINE_PACK_VERSION = 1 as const;
export const OFFLINE_PACK_KEY_PREFIX = "bashgino_offline_pack_v1";
/** The card's TTL: a week-old prescription is not worth trusting. */
export const OFFLINE_PACK_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Older than a day → the offline screens say so. */
export const OFFLINE_PACK_STALE_MS = 24 * 60 * 60 * 1000;
/** Hard ceiling for the JSON text on a shared, quota-limited device. */
export const MAX_OFFLINE_PACK_BYTES = 200 * 1024;

export interface OfflinePackCatalogue {
  /** Exercise id → Persian display name. */
  names: Record<string, string>;
  /** Exercise id → resolved artwork URL (metadata only). */
  images: Record<string, string>;
}

export interface OfflinePackDocument {
  v: typeof OFFLINE_PACK_VERSION;
  orgId: string;
  clientProfileId: string;
  planId: string;
  revision: number;
  /** ISO timestamp of this build. */
  fetchedAt: string;
  windowDays: number;
  today: TodayWorkout;
  schedule: WorkoutSchedule;
  /** Day id → the exact payload the overview/runner would have fetched. */
  days: Record<string, WorkoutDayDetail>;
  catalogue: OfflinePackCatalogue;
}

export interface OfflinePackIdentity {
  orgId: string;
  clientProfileId: string;
  planId: string;
  revision: number;
  fetchedAt: string;
}

export interface SyncOfflinePackResult {
  status: "no-plan" | "built" | "refreshed" | "replaced";
  pack: OfflinePackDocument | null;
  bytes: number;
}

type PackListener = (pack: OfflinePackDocument | null) => void;
const listeners = new Map<string, Set<PackListener>>();

/** UI hooks subscribe here so a reconnect can swap the pack under a screen. */
export function subscribeOfflinePack(orgId: string, listener: PackListener): () => void {
  const set = listeners.get(orgId) ?? new Set<PackListener>();
  set.add(listener);
  listeners.set(orgId, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(orgId);
  };
}

function emitOfflinePack(orgId: string, pack: OfflinePackDocument | null): void {
  for (const listener of listeners.get(orgId) ?? []) listener(pack);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** Local `YYYY-MM-DD` — the same helper the screens use for the API date. */
export function isoToday(now: Date = new Date()): string {
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}

/**
 * The literal key the card asks for: org + profile + plan + revision +
 * fetchedAt. Colons are safe in AsyncStorage keys; every segment is an id or an
 * ISO timestamp, neither of which contains one.
 */
export function offlinePackStorageKey(identity: OfflinePackIdentity): string {
  return [
    OFFLINE_PACK_KEY_PREFIX,
    identity.orgId,
    identity.clientProfileId,
    identity.planId,
    String(identity.revision),
    identity.fetchedAt,
  ].join(":");
}

export function offlinePackKeyPrefixForOrg(orgId: string): string {
  return `${OFFLINE_PACK_KEY_PREFIX}:${orgId}:`;
}

/** The plan summary the overview expects, rebuilt from the full plan row. */
export function planSummaryOf(plan: TrainingPlan): PlanSummary {
  return {
    id: plan.id,
    name: plan.name,
    goal: plan.goal,
    schedule_mode: plan.schedule_mode,
    start_date: plan.start_date,
    end_date: plan.end_date,
    revision_number: plan.revision_number,
    days: (plan.days ?? []).map((day) => ({
      id: day.id,
      day_number: day.day_number,
      name: day.name,
      weekday: day.weekday,
      scheduled_date: day.scheduled_date,
      exercise_count: day.exercises?.length ?? 0,
    })),
  };
}

/**
 * UTF-8 bytes, not `String.length`: Persian is one UTF-16 unit but two bytes,
 * and the quota is bytes on disk. A for-of loop also counts surrogate pairs
 * correctly instead of treating them as two 3-byte chars.
 */
export function utf8ByteLength(value: string): number {
  let bytes = 0;
  for (const char of value) {
    const code = char.codePointAt(0) ?? 0;
    if (code <= 0x7f) bytes += 1;
    else if (code <= 0x7ff) bytes += 2;
    else if (code <= 0xffff) bytes += 3;
    else bytes += 4;
  }
  return bytes;
}

/**
 * Serialize with the quota gate. Artwork URLs are the first thing to go: the
 * prescription is load-bearing, a picture is not. Returns the exact document
 * that was serialized, because the caller must store the trimmed version.
 */
export function serializeOfflinePack(pack: OfflinePackDocument): {
  pack: OfflinePackDocument;
  json: string;
  bytes: number;
} {
  let candidate = pack;
  let json = JSON.stringify(candidate);
  let bytes = utf8ByteLength(json);

  if (bytes > MAX_OFFLINE_PACK_BYTES) {
    candidate = {
      ...pack,
      catalogue: { names: pack.catalogue.names, images: {} },
    };
    json = JSON.stringify(candidate);
    bytes = utf8ByteLength(json);
  }

  if (bytes > MAX_OFFLINE_PACK_BYTES) {
    throw new RangeError(
      `offline pack is ${bytes} bytes, over the ${MAX_OFFLINE_PACK_BYTES}-byte cap`,
    );
  }
  return { pack: candidate, json, bytes };
}

function normalizeDay(value: unknown): WorkoutDayDetail | null {
  if (!isRecord(value)) return null;
  const day = value.day;
  const plan = value.plan;
  if (!isRecord(day) || !isRecord(plan)) return null;
  if (!asString(day.id) || !Array.isArray(day.exercises)) return null;
  return value as unknown as WorkoutDayDetail;
}

/** Never throws. Returns null for corrupt, foreign or expired entries. */
export function parseOfflinePack(
  raw: string | null | undefined,
  orgId: string,
  now: number = Date.now(),
): OfflinePackDocument | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  if (parsed.v !== OFFLINE_PACK_VERSION) return null;
  if (parsed.orgId !== orgId) return null;

  const clientProfileId = asString(parsed.clientProfileId);
  const planId = asString(parsed.planId);
  const fetchedAt = asString(parsed.fetchedAt);
  const revision = asFiniteNumber(parsed.revision);
  const fetchedTime = fetchedAt ? Date.parse(fetchedAt) : Number.NaN;
  if (!clientProfileId || !planId || !fetchedAt || revision === null) return null;
  if (Number.isNaN(fetchedTime)) return null;
  if (now - fetchedTime > OFFLINE_PACK_TTL_MS) return null;
  if (!isRecord(parsed.today) || !isRecord(parsed.schedule) || !isRecord(parsed.days)) {
    return null;
  }

  const days: Record<string, WorkoutDayDetail> = {};
  for (const [dayId, value] of Object.entries(parsed.days)) {
    const detail = normalizeDay(value);
    if (!detail) return null;
    days[dayId] = detail;
  }

  const catalogue = isRecord(parsed.catalogue) ? parsed.catalogue : {};
  return {
    v: OFFLINE_PACK_VERSION,
    orgId,
    clientProfileId,
    planId,
    revision,
    fetchedAt,
    windowDays:
      asFiniteNumber(parsed.windowDays) ?? PLAN_SCHEDULE_WINDOW_DAYS,
    today: parsed.today as unknown as TodayWorkout,
    schedule: parsed.schedule as unknown as WorkoutSchedule,
    days,
    catalogue: {
      names: isRecord(catalogue.names)
        ? (catalogue.names as Record<string, string>)
        : {},
      images: isRecord(catalogue.images)
        ? (catalogue.images as Record<string, string>)
        : {},
    },
  };
}

async function listPackKeys(orgId: string): Promise<string[]> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    return keys.filter((key) => key.startsWith(offlinePackKeyPrefixForOrg(orgId)));
  } catch {
    return [];
  }
}

/**
 * The newest usable pack for this workspace. Expired/corrupt keys are deleted
 * during the read; a phone that was offline for eight days wakes up clean.
 */
export async function readOfflinePack(
  orgId: string,
  now: number = Date.now(),
): Promise<OfflinePackDocument | null> {
  const keys = await listPackKeys(orgId);
  if (keys.length === 0) return null;

  let pairs: Awaited<ReturnType<typeof AsyncStorage.multiGet>> = [];
  try {
    pairs = await AsyncStorage.multiGet(keys);
  } catch {
    return null;
  }

  let best: OfflinePackDocument | null = null;
  const rejected: string[] = [];
  for (const [key, raw] of pairs) {
    const pack = parseOfflinePack(raw, orgId, now);
    if (!pack) {
      rejected.push(key);
      continue;
    }
    if (!best || Date.parse(pack.fetchedAt) > Date.parse(best.fetchedAt)) {
      best = pack;
    }
  }

  if (rejected.length > 0) {
    try {
      await AsyncStorage.multiRemove(rejected);
    } catch {
      // The stale file stays on disk but is never returned again.
    }
  }
  return best;
}

/** Convenience for the two workout screens. */
export async function readOfflinePackDay(
  orgId: string,
  dayId: string,
  now: number = Date.now(),
): Promise<{ pack: OfflinePackDocument; detail: WorkoutDayDetail } | null> {
  const pack = await readOfflinePack(orgId, now);
  const detail = pack?.days[dayId];
  return pack && detail ? { pack, detail } : null;
}

export function packAgeMs(pack: OfflinePackDocument, now: number = Date.now()): number {
  const fetched = Date.parse(pack.fetchedAt);
  return Number.isNaN(fetched) ? Number.POSITIVE_INFINITY : Math.max(0, now - fetched);
}

export function isOfflinePackStale(
  pack: OfflinePackDocument,
  now: number = Date.now(),
): boolean {
  return packAgeMs(pack, now) > OFFLINE_PACK_STALE_MS || pack.today.date !== isoToday(new Date(now));
}

/** Remove every pack, or just one workspace's, and notify mounted screens. */
export async function clearOfflinePacks(orgId?: string): Promise<void> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const prefix = orgId ? offlinePackKeyPrefixForOrg(orgId) : `${OFFLINE_PACK_KEY_PREFIX}:`;
    const targets = keys.filter((key) => key.startsWith(prefix));
    if (targets.length > 0) await AsyncStorage.multiRemove(targets);
  } catch {
    // Storage unavailable: nothing to clear.
  }
  if (orgId) emitOfflinePack(orgId, null);
  else for (const key of [...listeners.keys()]) emitOfflinePack(key, null);
}

async function writeOfflinePack(
  pack: OfflinePackDocument,
): Promise<{ pack: OfflinePackDocument; bytes: number }> {
  const serialized = serializeOfflinePack(pack);
  const key = offlinePackStorageKey(pack);
  await AsyncStorage.setItem(key, serialized.json);

  // One pack per trainee profile: a new revision or a new active plan replaces
  // the old snapshot instead of leaving two candidates for the reader.
  const prefix = `${offlinePackKeyPrefixForOrg(pack.orgId)}${pack.clientProfileId}:`;
  const keys = await listPackKeys(pack.orgId);
  const obsolete = keys.filter((existing) => existing !== key && existing.startsWith(prefix));
  if (obsolete.length > 0) {
    try {
      await AsyncStorage.multiRemove(obsolete);
    } catch {
      // Harmless: the reader picks the newest fetchedAt anyway.
    }
  }
  return { pack: serialized.pack, bytes: serialized.bytes };
}

/**
 * Fetch and store the pack. Called on login/foreground/reconnect; a failure
 * leaves the previous pack in place, because a stale pack is better than a hole.
 */
export async function syncOfflinePack(orgId: string): Promise<SyncOfflinePackResult> {
  const previous = await readOfflinePack(orgId);

  const plans = await api.getTrainingPlans(orgId);
  const active = (plans ?? [])
    .filter((plan) => plan.status === "ACTIVE" && (plan.days?.length ?? 0) > 0)
    .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0];

  if (!active) {
    // An archived/deleted plan must not keep answering offline reads.
    await clearOfflinePacks(orgId);
    return { status: "no-plan", pack: null, bytes: 0 };
  }

  const todayIso = isoToday();
  const [today, schedule] = await Promise.all([
    api.getTodayWorkout(orgId, todayIso),
    api.getWorkoutSchedule(orgId, { from: todayIso, days: PLAN_SCHEDULE_WINDOW_DAYS }),
  ]);

  const summary = planSummaryOf(active);
  const days: Record<string, WorkoutDayDetail> = {};
  for (const day of active.days ?? []) {
    days[day.id] = { plan: summary, day, session: null };
  }

  // Today's detail adds the session row (is this day already logged?) and the
  // newest previous weights. It is one request, and a failure must not abort
  // the whole pack — the composed day above is still usable.
  if (today.day) {
    try {
      const fetched = await api.getWorkoutDay(orgId, today.day.id, todayIso);
      // The plan list is the revision authority; the day endpoint has no
      // `revision_number`, so keep our summary instead of letting a stale copy
      // overwrite the freshness stamp the pack was built with.
      days[today.day.id] = { ...fetched, plan: summary };
    } catch {
      // Keep the composed detail.
    }
  }

  const exerciseIds = [
    ...new Set(
      Object.values(days).flatMap((detail) =>
        (detail.day.exercises ?? []).map((exercise) => exercise.exercise),
      ),
    ),
  ].filter(Boolean);

  const names: Record<string, string> = {};
  const images: Record<string, string> = {};
  if (exerciseIds.length > 0) {
    try {
      const response = await api.getExercises({ ids: exerciseIds });
      const rows = Array.isArray(response) ? response : response.results ?? [];
      for (const row of rows) {
        const url = resolveMediaUrl(row.image_urls?.[0] ?? row.thumbnail_url ?? null);
        if (url) images[row.id] = url;
        if (row.localized_name) names[row.id] = row.localized_name;
      }
    } catch {
      // Names fall back to `exercise_name` on each row; artwork falls back to a
      // placeholder. Neither is a reason to keep the trainee offline-dark.
    }
  }

  const fetchedAt = new Date().toISOString();
  const pack: OfflinePackDocument = {
    v: OFFLINE_PACK_VERSION,
    orgId,
    clientProfileId: active.client_profile,
    planId: active.id,
    revision: active.revision_number ?? 0,
    fetchedAt,
    windowDays: PLAN_SCHEDULE_WINDOW_DAYS,
    today,
    schedule,
    days,
    catalogue: { names, images },
  };

  const stored = await writeOfflinePack(pack);
  console.info(
    `[offline-pack] stored ${stored.bytes} bytes for org=${orgId} plan=${pack.planId} rev=${pack.revision}`,
  );
  emitOfflinePack(orgId, stored.pack);

  const replaced =
    previous !== null &&
    (previous.planId !== pack.planId ||
      previous.clientProfileId !== pack.clientProfileId ||
      previous.revision !== pack.revision);
  if (replaced) {
    // The server says the prescription changed: every live workout surface must
    // refetch now, not keep rendering the previous revision.
    await invalidatePlanQueries();
  }

  return {
    status: previous ? (replaced ? "replaced" : "refreshed") : "built",
    pack: stored.pack,
    bytes: stored.bytes,
  };
}
