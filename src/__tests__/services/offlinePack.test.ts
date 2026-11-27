/**
 * T6 / T8 / T9 — the offline pack contract.
 *
 * What is pinned here:
 * - one build stores the 21-day schedule, today, every day's prescription and
 *   the catalogue text/URLs under a key that carries org + profile + plan +
 *   revision + fetchedAt;
 * - a reconnect that sees a new server revision replaces the pack and
 *   invalidates the plan queries (T8);
 * - a seven-day-old snapshot is deleted on read;
 * - two accounts sharing a phone cannot read each other's pack, and logout
 *   clears it (T9);
 * - the 200 KB text cap drops artwork first, then refuses the write (T9).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";

import type {
  ExerciseListItem,
  TodayWorkout,
  TrainingPlan,
  TrainingPlanDay,
  WorkoutDayDetail,
  WorkoutSchedule,
  WorkoutSessionSummary,
} from "@bashgino/types";

import * as api from "@/services/api/endpoints";
import { invalidatePlanQueries } from "@/services/query";
import {
  MAX_OFFLINE_PACK_BYTES,
  OFFLINE_PACK_TTL_MS,
  clearOfflinePacks,
  isOfflinePackStale,
  isoToday,
  offlinePackStorageKey,
  parseOfflinePack,
  readOfflinePack,
  serializeOfflinePack,
  syncOfflinePack,
  utf8ByteLength,
  type OfflinePackDocument,
} from "@/services/offline/pack";

jest.mock("@/services/api/endpoints", () => ({
  getTrainingPlans: jest.fn(),
  getTodayWorkout: jest.fn(),
  getWorkoutSchedule: jest.fn(),
  getWorkoutDay: jest.fn(),
  getExercises: jest.fn(),
  completeWorkout: jest.fn(),
}));

jest.mock("@/services/query", () => ({
  invalidatePlanQueries: jest.fn(async () => undefined),
}));

const mockedApi = jest.mocked(api);
const mockedInvalidate = jest.mocked(invalidatePlanQueries);

function exercise(id: string, name: string, duration: number | null = null) {
  return {
    id: `row-${id}`,
    exercise: id,
    exercise_name: name,
    alternative_exercise: null,
    order_index: 1,
    target_sets: 3,
    target_reps: duration ? "0" : "10",
    target_reps_per_set: duration ? null : [10, 10, 10],
    superset_group: null,
    target_duration_seconds: duration,
    target_weight_kg: 40,
    previous_actual_weight_kg: 37.5,
    target_rpe: null,
    rest_interval_seconds: 60,
    tempo: null,
    coach_instructions: "آرام و کنترل‌شده",
  };
}

const day: TrainingPlanDay = {
  id: "day-1",
  day_number: 1,
  name: "روز سینه",
  description: null,
  order_index: 1,
  weekday: 0,
  scheduled_date: null,
  exercises: [
    { ...exercise("ex-1", "Barbell Bench Press"), id: "row-1" },
    { ...exercise("ex-2", "Plank", 45), id: "row-2" },
  ],
} as unknown as TrainingPlanDay;

function plan(revision: number, name = "برنامه قدرتی"): TrainingPlan {
  return {
    id: "plan-1",
    organization: "org-1",
    client_profile: "cp-1",
    client_name: "کاربر تست",
    creator_membership: null,
    creator_name: null,
    name,
    description: null,
    goal: "STRENGTH",
    start_date: "2026-11-01",
    end_date: null,
    schedule_mode: "WEEKLY",
    status: "ACTIVE",
    revision_number: revision,
    days: [day],
    source_template: null,
    created_at: "2026-11-20T00:00:00Z",
    updated_at: "2026-11-20T00:00:00Z",
  };
}

function todayPayload(): TodayWorkout {
  return {
    date: isoToday(),
    weekday: 0,
    schedule_mode: "WEEKLY",
    reason: "SCHEDULED",
    plan: {
      id: "plan-1",
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      schedule_mode: "WEEKLY",
      start_date: "2026-11-01",
      end_date: null,
      revision_number: 3,
      days: [],
    },
    day,
    next_date: null,
    next_day: null,
  };
}

function schedulePayload(): WorkoutSchedule {
  return {
    from: isoToday(),
    to: isoToday(),
    plan: {
      id: "plan-1",
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      schedule_mode: "WEEKLY",
      start_date: "2026-11-01",
      end_date: null,
    },
    occurrences: [
      {
        date: isoToday(),
        weekday: 0,
        is_today: true,
        status: "SCHEDULED",
        day: {
          id: "day-1",
          name: "روز سینه",
          day_number: 1,
          weekday: 0,
          exercise_count: 2,
          set_count: 6,
        },
      },
    ],
  };
}

const catalogueRow = {
  id: "ex-1",
  canonical_name: "Barbell Bench Press",
  localized_name: "پرس سینه هالتر",
  thumbnail_url: "http://localhost:9000/media/bench.png",
  image_urls: ["http://localhost:9000/media/bench.png"],
  category: null,
  movement_pattern: null,
  exercise_type: null,
  difficulty: null,
  primary_muscles: [],
  equipment: [],
  is_deprecated: false,
} as unknown as ExerciseListItem;

function detailFor(): WorkoutDayDetail {
  return {
    plan: {
      id: "plan-1",
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      schedule_mode: "WEEKLY",
      start_date: "2026-11-01",
      end_date: null,
    },
    day,
    session: null,
  };
}

function resetApi(revision = 3) {
  mockedApi.getTrainingPlans.mockResolvedValue([plan(revision)]);
  mockedApi.getTodayWorkout.mockResolvedValue(todayPayload());
  mockedApi.getWorkoutSchedule.mockResolvedValue(schedulePayload());
  mockedApi.getWorkoutDay.mockResolvedValue(detailFor());
  mockedApi.getExercises.mockResolvedValue([catalogueRow]);
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  resetApi();
});

describe("T6 · offline pack build", () => {
  it("stores schedule 21 + today + day details + catalogue under the full identity key", async () => {
    const result = await syncOfflinePack("org-1");

    expect(result.status).toBe("built");
    expect(result.pack?.revision).toBe(3);
    expect(result.bytes).toBeGreaterThan(0);
    expect(result.bytes).toBeLessThan(MAX_OFFLINE_PACK_BYTES);

    // The pack window is the single shared 21-day constant, not a local 14.
    expect(mockedApi.getWorkoutSchedule).toHaveBeenCalledWith("org-1", {
      from: expect.any(String),
      days: 21,
    });
    expect(mockedApi.getWorkoutDay).toHaveBeenCalledWith("org-1", "day-1", isoToday());

    const stored = await readOfflinePack("org-1");
    expect(stored).not.toBeNull();
    expect(stored?.orgId).toBe("org-1");
    expect(stored?.clientProfileId).toBe("cp-1");
    expect(stored?.planId).toBe("plan-1");
    expect(stored?.today.date).toBe(isoToday());
    expect(stored?.days["day-1"]?.day.exercises).toHaveLength(2);
    expect(stored?.catalogue.names["ex-1"]).toBe("پرس سینه هالتر");
    // Artwork is a URL, rewritten away from localhost, never a blob.
    expect(stored?.catalogue.images["ex-1"]).toContain(":9000/media/bench.png");
    expect(stored?.catalogue.images["ex-1"]).not.toContain("localhost");

    const keys = await AsyncStorage.getAllKeys();
    expect(
      keys.some((key) =>
        key.startsWith(`bashgino_offline_pack_v1:org-1:cp-1:plan-1:3:${stored?.fetchedAt}`),
      ),
    ).toBe(true);
  });

  it("ignores a corrupt payload and refuses a foreign workspace", () => {
    expect(parseOfflinePack("{not json", "org-1")).toBeNull();
    expect(parseOfflinePack(JSON.stringify({ v: 1, orgId: "org-2" }), "org-1")).toBeNull();
  });

  it("keeps a logged session's manual duration through the reader (card #51)", async () => {
    // The day detail is stored as-is (the reader only validates the fields it
    // navigates by), so a hand-logged length must survive a pack round-trip —
    // both a number and an explicit null.
    const pack = await buildPackForTest();
    const packDay = pack.days["day-1"];
    if (!packDay) throw new Error("fixture day missing");

    const session = (duration: number | null): WorkoutSessionSummary =>
      ({
        id: `session-${duration}`,
        client_profile: "cp-1",
        plan_day_id: "day-1",
        plan_day_name: "روز سینه",
        plan_name: "برنامه قدرتی",
        started_at: "2026-11-26T10:00:00.000Z",
        completed_at: "2026-11-26T10:50:00.000Z",
        status: "COMPLETED",
        client_notes: null,
        set_count: 1,
        completed_set_count: 1,
        exercise_count: 1,
        duration_minutes: duration,
        duration_seconds: duration === null ? 3000 : duration * 60,
        total_volume_kg: 400,
      }) as WorkoutSessionSummary;

    for (const minutes of [50, null]) {
      const withSession: OfflinePackDocument = {
        ...pack,
        days: { ...pack.days, "day-1": { ...packDay, session: session(minutes) } },
      };
      const parsed = parseOfflinePack(serializeOfflinePack(withSession).json, "org-1");
      expect(parsed?.days["day-1"]?.session?.duration_minutes).toBe(minutes);
      expect(parsed?.days["day-1"]?.session).toHaveProperty("duration_minutes", minutes);
    }
  });
});

describe("T8 · reconnect freshness gate", () => {
  it("replaces the pack and invalidates plan queries when the revision changes", async () => {
    const first = await syncOfflinePack("org-1");
    expect(first.status).toBe("built");
    const firstKeyCount = (await AsyncStorage.getAllKeys()).length;

    resetApi(4);
    mockedApi.getTrainingPlans.mockResolvedValue([plan(4, "برنامه قدرتی — نسخه ۲")]);
    const second = await syncOfflinePack("org-1");

    expect(second.status).toBe("replaced");
    expect(mockedInvalidate).toHaveBeenCalledTimes(1);
    expect(second.pack?.revision).toBe(4);

    const stored = await readOfflinePack("org-1");
    expect(stored?.revision).toBe(4);
    expect(stored?.days["day-1"]?.plan.name).toBe("برنامه قدرتی — نسخه ۲");
    // The replaced snapshot's key is pruned; one trainee profile owns one pack.
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.filter((key) => key.startsWith("bashgino_offline_pack_v1:org-1:")).length).toBe(
      firstKeyCount,
    );
  });

  it("deletes a pack past its seven-day TTL instead of serving it", async () => {
    const oldFetchedAt = new Date(Date.now() - OFFLINE_PACK_TTL_MS - 60_000).toISOString();
    const expired = {
      ...(await buildPackForTest()),
      fetchedAt: oldFetchedAt,
    };
    await AsyncStorage.clear();
    await AsyncStorage.setItem(offlinePackStorageKey(expired), JSON.stringify(expired));

    expect(await readOfflinePack("org-1")).toBeNull();
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.some((key) => key.includes(oldFetchedAt))).toBe(false);
  });

  it("marks a day-old pack stale and a fresh one not stale", async () => {
    const fresh = await buildPackForTest();
    expect(isOfflinePackStale(fresh)).toBe(false);

    const old = { ...fresh, fetchedAt: new Date(Date.now() - 2 * 86_400_000).toISOString() };
    expect(isOfflinePackStale(old)).toBe(true);
  });
});

describe("T9 · quota and shared device", () => {
  it("cannot read another workspace's pack and clears on logout", async () => {
    await syncOfflinePack("org-1");

    expect(await readOfflinePack("org-2")).toBeNull();

    await clearOfflinePacks();
    expect(await readOfflinePack("org-1")).toBeNull();
    const keys = await AsyncStorage.getAllKeys();
    expect(keys.some((key) => key.startsWith("bashgino_offline_pack_v1:"))).toBe(false);
  });

  it("keeps the pack under 200 KB and drops artwork URLs before refusing a write", async () => {
    const pack = await buildPackForTest();
    const packDay = pack.days["day-1"];
    if (!packDay) throw new Error("fixture day missing");
    const json = JSON.stringify(pack);
    expect(utf8ByteLength(json)).toBeLessThan(MAX_OFFLINE_PACK_BYTES);

    const oversizedImages = {
      ...pack,
      catalogue: {
        ...pack.catalogue,
        images: { "ex-1": `https://media.example.com/${"x".repeat(MAX_OFFLINE_PACK_BYTES)}.png` },
      },
    };
    const trimmed = serializeOfflinePack(oversizedImages);
    expect(trimmed.bytes).toBeLessThan(MAX_OFFLINE_PACK_BYTES);
    expect(trimmed.pack.catalogue.images).toEqual({});
    // The prescription text survives; only metadata is sacrificed.
    expect(trimmed.pack.days["day-1"]?.day.exercises).toHaveLength(2);

    const oversizedText: OfflinePackDocument = {
      ...pack,
      days: {
        ...pack.days,
        "day-1": {
          ...packDay,
          day: {
            ...packDay.day,
            description: "ا".repeat(MAX_OFFLINE_PACK_BYTES),
          },
        },
      },
    };
    expect(() => serializeOfflinePack(oversizedText)).toThrow(RangeError);
  });
});

/** Serialize the pack built by the API mocks without touching storage again. */
async function buildPackForTest(): Promise<OfflinePackDocument> {
  await syncOfflinePack("org-1");
  const stored = await readOfflinePack("org-1");
  if (!stored) throw new Error("pack was not stored");
  return stored;
}
