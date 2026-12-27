/**
 * Live workout draft (card #161) — the client-side contract of the workout
 * execution state machine, shared by the day overview and the guided player.
 *
 * States: pending (no draft) → in_progress (draft exists) → completed (only the
 * completion endpoint promotes the draft). The draft is kept in AsyncStorage
 * instantly on every change (the backup) and PUT to
 * `/workout-sessions/draft/` with a 400 ms debounce. Timers/dialogs never save.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import type { FlowExercise } from "@bashgino/domain";
import type {
  WorkoutDaySession,
  WorkoutDraftPayload,
  WorkoutLogSet,
} from "@bashgino/types";

/** Debounce for the API write; AsyncStorage is written immediately. */
export const DRAFT_DEBOUNCE_MS = 400;

export const DRAFT_STORAGE_PREFIX = "bashgino_workout_draft:";

/** One touched set of the draft (completed, or weight/reps edited). */
export interface DraftSet {
  exerciseId: string;
  /** 1-based set number inside the exercise (the API's `set_number`). */
  setIndex: number;
  weightKg: number | null;
  reps: number | null;
  completed: boolean;
  completedAt: string | null;
}

/** The persisted draft — same field names as the prototype's draft metadata. */
export interface WorkoutDraft {
  sessionId: string;
  dayId: string;
  date: string;
  status: "in_progress";
  startedAt: string;
  lastUpdatedAt: string;
  optionalManualDurationMin: number | null;
  notes: string;
  sets: DraftSet[];
}

export function draftStorageKey(dayId: string, date: string): string {
  return `${DRAFT_STORAGE_PREFIX}${dayId}:${date}`;
}

export function draftSetKey(exerciseId: string, setIndex: number): string {
  return `${exerciseId}:${setIndex}`;
}

function isDraftSet(value: unknown): value is DraftSet {
  if (!value || typeof value !== "object") return false;
  const set = value as Record<string, unknown>;
  return (
    typeof set.exerciseId === "string" &&
    set.exerciseId.length > 0 &&
    typeof set.setIndex === "number" &&
    Number.isInteger(set.setIndex) &&
    set.setIndex >= 1 &&
    typeof set.completed === "boolean"
  );
}

export function normalizeDraft(raw: unknown): WorkoutDraft | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  if (value.status !== "in_progress") return null;
  if (typeof value.sessionId !== "string" || !value.sessionId) return null;
  if (typeof value.startedAt !== "string") return null;
  if (!Array.isArray(value.sets)) return null;
  const sets = value.sets.filter(isDraftSet).map((set) => ({
    exerciseId: set.exerciseId,
    setIndex: set.setIndex,
    weightKg: typeof set.weightKg === "number" ? set.weightKg : null,
    reps: typeof set.reps === "number" ? set.reps : null,
    completed: set.completed,
    completedAt: typeof set.completedAt === "string" ? set.completedAt : null,
  }));
  return {
    sessionId: value.sessionId,
    dayId: typeof value.dayId === "string" ? value.dayId : "",
    date: typeof value.date === "string" ? value.date : "",
    status: "in_progress",
    startedAt: value.startedAt,
    lastUpdatedAt:
      typeof value.lastUpdatedAt === "string" ? value.lastUpdatedAt : value.startedAt,
    optionalManualDurationMin:
      typeof value.optionalManualDurationMin === "number"
        ? value.optionalManualDurationMin
        : null,
    notes: typeof value.notes === "string" ? value.notes : "",
    sets,
  };
}

export async function readStoredDraft(
  dayId: string,
  date: string,
): Promise<WorkoutDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(draftStorageKey(dayId, date));
    if (!raw) return null;
    return normalizeDraft(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function writeStoredDraft(draft: WorkoutDraft): Promise<void> {
  try {
    await AsyncStorage.setItem(draftStorageKey(draft.dayId, draft.date), JSON.stringify(draft));
  } catch {
    // Storage failure keeps the in-memory draft usable for this attempt.
  }
}

export async function clearStoredDraft(dayId: string, date: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(draftStorageKey(dayId, date));
  } catch {
    // ignore
  }
}

/**
 * Build the client draft from the day endpoint's live session payload
 * (`status === "IN_PROGRESS"`). Completed sessions are history, not a draft.
 */
export function draftFromSession(
  session: WorkoutDaySession | null | undefined,
  dayId: string,
  date: string,
): WorkoutDraft | null {
  if (!session || session.status !== "IN_PROGRESS") return null;
  const sessionId = session.client_session_uuid || "";
  if (!sessionId) return null;
  const rows: WorkoutLogSet[] = Array.isArray(session.sets) ? session.sets : [];
  const sets: DraftSet[] = rows.map((item) => ({
    exerciseId: item.exercise,
    setIndex: item.set_number,
    weightKg: item.actual_weight_kg ?? null,
    reps: item.actual_reps ?? null,
    completed: Boolean(item.is_completed),
    completedAt: null,
  }));
  return {
    sessionId,
    dayId,
    date,
    status: "in_progress",
    startedAt: session.started_at || new Date().toISOString(),
    lastUpdatedAt: session.updated_at || session.started_at || new Date().toISOString(),
    optionalManualDurationMin: session.duration_minutes ?? null,
    notes: session.client_notes || "",
    sets,
  };
}

export interface ResolvedDraft {
  draft: WorkoutDraft | null;
  source: "none" | "local" | "server";
}

/** A strictly newer local backup wins; a tie (or no local copy) → server. */
export function resolveDraft(
  local: WorkoutDraft | null,
  server: WorkoutDraft | null,
  serverUpdatedAt?: string | null,
): ResolvedDraft {
  if (!server && !local) return { draft: null, source: "none" };
  if (!server) return { draft: local, source: "local" };
  if (!local) return { draft: server, source: "server" };
  const localTime = Date.parse(local.lastUpdatedAt) || 0;
  const serverTime = Date.parse(serverUpdatedAt || server.lastUpdatedAt) || 0;
  if (local.sessionId === server.sessionId) {
    return localTime >= serverTime
      ? { draft: local, source: "local" }
      : { draft: server, source: "server" };
  }
  return localTime > serverTime
    ? { draft: local, source: "local" }
    : { draft: server, source: "server" };
}

/** Draft sets as a lookup keyed `exerciseId:setIndex`. */
export function draftSetMap(sets: DraftSet[]): Record<string, DraftSet> {
  const map: Record<string, DraftSet> = {};
  for (const set of sets) map[draftSetKey(set.exerciseId, set.setIndex)] = set;
  return map;
}

/** Map the draft's touched sets to the API's `sets` rows. */
export function toDraftApiSets(
  sets: DraftSet[],
  exercises: FlowExercise[],
): WorkoutDraftPayload["sets"] {
  const byId = new Map<string, FlowExercise>();
  for (const exercise of exercises) {
    if (!byId.has(exercise.exerciseId)) byId.set(exercise.exerciseId, exercise);
  }
  return sets.map((set) => {
    const exercise = byId.get(set.exerciseId);
    const timed = Boolean(exercise?.durationSeconds);
    return {
      exercise_id: set.exerciseId,
      set_number: set.setIndex,
      actual_reps: timed ? null : set.reps,
      actual_weight_kg: set.weightKg,
      actual_duration_seconds: timed ? (exercise?.durationSeconds ?? null) : null,
      is_completed: set.completed,
    };
  });
}
