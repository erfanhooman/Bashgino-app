/**
 * Offline submission outbox (card #46, Option B).
 *
 * A workout finished without a connection is not a failure — it is a promise
 * the phone has to keep. The payload is written verbatim under a namespaced key
 * (never the draft prefix: drafts are editor state with a 14-day TTL, this is
 * user data that must survive until the server acknowledges it), together with
 * the same `client_session_uuid` the online path would have sent. Replaying it
 * is therefore idempotent on the backend (ADR-011): a retry returns the existing
 * session instead of creating a duplicate, so a flush that crashes after the
 * server committed is safe.
 *
 * Nothing here marks an entry "failed". A 4xx is surfaced to the caller, but the
 * row stays queued; losing a gym session because a payload was temporarily
 * rejected is worse than one stale row. Only a 2xx removes an entry.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { onlineManager } from "@tanstack/react-query";

import type { CompleteWorkoutPayload } from "@bashgino/types";

import { ApiError } from "@/services/api/client";
import { completeWorkout } from "@/services/api/endpoints";

export const OUTBOX_STORAGE_KEY = "bashgino_offline_submissions_v1";
export const OUTBOX_VERSION = 1 as const;

type OutboxListener = () => void;
const listeners = new Set<OutboxListener>();

/** Screens use this to stop offering "start" for a workout already queued. */
export function subscribeWorkoutOutbox(listener: OutboxListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function emitOutboxChange(): void {
  for (const listener of listeners) listener();
}

export interface OfflineSubmission {
  v: typeof OUTBOX_VERSION;
  /** Same value the server keys idempotency on. */
  clientSessionUuid: string;
  orgId: string;
  payload: CompleteWorkoutPayload;
  queuedAt: string;
  attempts: number;
  lastAttemptAt: string | null;
}

interface OutboxDocument {
  v: typeof OUTBOX_VERSION;
  entries: OfflineSubmission[];
}

export interface EnqueueWorkoutOptions {
  orgId: string;
  payload: CompleteWorkoutPayload;
}

export interface FlushOutboxResult {
  synced: number;
  pending: number;
  /** True when the queue could not drain because there was no connection. */
  offline: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

function asFiniteNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : 0;
}

/**
 * One allowlisted nullable number, with the three states the API
 * distinguishes kept apart: absent (key not in the stored row), an explicit
 * `null` (kept as null), and a finite number (copied). Anything else is
 * unreadable and treated as absent.
 *
 * This is the whole reason the sanitizer exists: the outbox rebuilds the
 * payload field by field, so a key nobody allowlists here is silently stripped
 * before it is replayed. A regression test pins `duration_minutes` because that
 * is exactly how card #51's manual length was being lost.
 */
function copyNullable(
  source: Record<string, unknown>,
  target: Record<string, unknown>,
  key: string,
  normalize: (value: number) => number | undefined = (value) => value,
): void {
  if (!(key in source)) return;
  const value = source[key];
  if (value === null) {
    target[key] = null;
    return;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) return;
  const next = normalize(value);
  if (next !== undefined) target[key] = next;
}

/**
 * Whole minutes 1..1440 only. A stored 0 (or anything out of range) is a 400
 * on every retry, and the row would stay queued forever; dropping the key
 * degrades to "derive from the timestamps" instead, which the API accepts.
 */
function asDurationMinutes(value: number): number | undefined {
  return Number.isInteger(value) && value >= 1 && value <= 1440 ? value : undefined;
}

/** A queued row is only usable if the exact payload that will be posted exists. */
function normalizeSubmission(value: unknown): OfflineSubmission | null {
  if (!isRecord(value)) return null;
  if (value.v !== OUTBOX_VERSION) return null;
  const payload = value.payload;
  if (!isRecord(payload)) return null;

  const uuid = asString(value.clientSessionUuid) ?? asString(payload.client_session_uuid);
  const orgId = asString(value.orgId);
  const startedAt = asString(payload.started_at);
  if (!uuid || !orgId || !startedAt || !Array.isArray(payload.sets)) return null;
  if (payload.client_session_uuid !== uuid) return null;

  const sets: CompleteWorkoutPayload["sets"] = [];
  for (const row of payload.sets) {
    if (!isRecord(row)) return null;
    const exerciseId = asString(row.exercise_id);
    const setNumber = asFiniteNumber(row.set_number);
    if (!exerciseId || !Number.isInteger(setNumber) || setNumber < 1) return null;
    // Keep the payload the runner built: explicit nulls stay null and a field
    // the API never sent stays absent after a round-trip through storage.
    const set: Record<string, unknown> = {
      exercise_id: exerciseId,
      set_number: setNumber,
    };
    copyNullable(row, set, "actual_reps");
    copyNullable(row, set, "actual_weight_kg");
    copyNullable(row, set, "actual_rpe");
    copyNullable(row, set, "actual_duration_seconds");
    if (typeof row.is_completed === "boolean") set.is_completed = row.is_completed;
    sets.push(set as CompleteWorkoutPayload["sets"][number]);
  }

  // Manual duration (card #51): null/absent derives server-side, 1..1440 is
  // kept, and a corrupt value is dropped so the retry still succeeds.
  const restored: Record<string, unknown> = {
    client_session_uuid: uuid,
    plan_day_id: asString(payload.plan_day_id),
    started_at: startedAt,
    completed_at: asString(payload.completed_at) ?? undefined,
    client_notes: asString(payload.client_notes) ?? undefined,
  };
  copyNullable(payload, restored, "duration_minutes", asDurationMinutes);

  return {
    v: OUTBOX_VERSION,
    clientSessionUuid: uuid,
    orgId,
    payload: {
      ...(restored as unknown as CompleteWorkoutPayload),
      sets,
    },
    queuedAt: asString(value.queuedAt) ?? new Date().toISOString(),
    attempts: Math.max(0, Math.trunc(asFiniteNumber(value.attempts))),
    lastAttemptAt: asString(value.lastAttemptAt),
  };
}

/** Read every valid entry. Corrupt rows are dropped, never thrown at a screen. */
export async function readWorkoutOutbox(): Promise<OfflineSubmission[]> {
  let raw: string | null = null;
  try {
    raw = await AsyncStorage.getItem(OUTBOX_STORAGE_KEY);
  } catch {
    return [];
  }
  if (!raw) return [];

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!isRecord(parsed) || parsed.v !== OUTBOX_VERSION || !Array.isArray(parsed.entries)) {
    return [];
  }

  // Duplicate UUIDs are the same submission; the last write wins.
  const byUuid = new Map<string, OfflineSubmission>();
  for (const value of parsed.entries) {
    const entry = normalizeSubmission(value);
    if (!entry) continue;
    byUuid.set(entry.clientSessionUuid, entry);
  }
  return [...byUuid.values()];
}

async function writeWorkoutOutbox(entries: OfflineSubmission[]): Promise<void> {
  if (entries.length === 0) {
    await AsyncStorage.removeItem(OUTBOX_STORAGE_KEY);
  } else {
    const document: OutboxDocument = { v: OUTBOX_VERSION, entries };
    await AsyncStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(document));
  }
  emitOutboxChange();
}

/**
 * Buffer one workout. Re-enqueuing the same UUID replaces the row instead of
 * appending: the user pressing "ثبت" twice offline must still produce one POST.
 */
export async function enqueueWorkoutSubmission({
  orgId,
  payload,
}: EnqueueWorkoutOptions): Promise<OfflineSubmission> {
  const uuid = payload.client_session_uuid;
  if (!uuid) throw new Error("client_session_uuid is required for offline submission");

  const entries = await readWorkoutOutbox();
  const existing = entries.find((entry) => entry.clientSessionUuid === uuid);
  const entry: OfflineSubmission = {
    v: OUTBOX_VERSION,
    clientSessionUuid: uuid,
    orgId,
    payload,
    queuedAt: existing?.queuedAt ?? new Date().toISOString(),
    attempts: existing?.attempts ?? 0,
    lastAttemptAt: existing?.lastAttemptAt ?? null,
  };
  const next = existing
    ? entries.map((row) => (row.clientSessionUuid === uuid ? entry : row))
    : [...entries, entry];
  await writeWorkoutOutbox(next);
  return entry;
}

function isTransportFailure(error: unknown): boolean {
  return error instanceof ApiError && error.status === 0;
}

/**
 * Drain the queue. Stops as soon as the radio is gone instead of trying every
 * row against a dead connection; the rest stay queued for the next reconnect.
 */
export async function flushWorkoutOutbox(): Promise<FlushOutboxResult> {
  const entries = await readWorkoutOutbox();
  if (entries.length === 0) return { synced: 0, pending: 0, offline: false };
  if (!onlineManager.isOnline()) {
    return { synced: 0, pending: entries.length, offline: true };
  }

  const done = new Set<string>();
  const touched = new Map<string, OfflineSubmission>();
  let synced = 0;
  let offline = false;

  for (const entry of entries) {
    if (!onlineManager.isOnline()) {
      offline = true;
      break;
    }
    try {
      await completeWorkout(entry.orgId, entry.payload);
      done.add(entry.clientSessionUuid);
      synced += 1;
    } catch (error) {
      touched.set(entry.clientSessionUuid, {
        ...entry,
        attempts: entry.attempts + 1,
        lastAttemptAt: new Date().toISOString(),
      });
      if (isTransportFailure(error)) {
        // The connection died mid-flush; leave this and every later row alone.
        offline = true;
        break;
      }
    }
  }

  const remaining = entries
    .filter((entry) => !done.has(entry.clientSessionUuid))
    .map((entry) => touched.get(entry.clientSessionUuid) ?? entry);

  // A no-op flush must not rewrite storage (or a read-only filesystem would
  // turn an offline reconnect into an error toast). A rejected attempt does
  // need a write: the attempt counter is how the queue tells a repeated 4xx
  // apart from a fresh row.
  if (synced > 0 || touched.size > 0 || remaining.length !== entries.length) {
    await writeWorkoutOutbox(remaining);
  }

  return { synced, pending: remaining.length, offline };
}

/** Logout only: a pending workout must never be posted into another account. */
export async function clearWorkoutOutbox(): Promise<void> {
  try {
    await AsyncStorage.removeItem(OUTBOX_STORAGE_KEY);
  } catch {
    // Storage unavailable: nothing to clear.
  }
  emitOutboxChange();
}

/** For the hub's "queued" affordance and tests. */
export async function countWorkoutOutbox(): Promise<number> {
  return (await readWorkoutOutbox()).length;
}

/** Is this plan day already waiting in the outbox? */
export async function hasPendingWorkoutForDay(
  orgId: string,
  dayId: string | null | undefined,
): Promise<boolean> {
  if (!dayId) return false;
  const entries = await readWorkoutOutbox();
  return entries.some(
    (entry) => entry.orgId === orgId && entry.payload.plan_day_id === dayId,
  );
}
