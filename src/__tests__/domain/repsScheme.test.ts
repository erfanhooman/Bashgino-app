/**
 * Mobile half of card #43 — per-set rep schemes (pyramids).
 *
 * The domain already had `parseRepsList` / `resolveRepsPerSet`; this suite pins
 * the two wirings that were missing:
 *
 *   - the write/read contract: `target_reps_list` is serialized (a typed
 *     pyramid is adopted, a two-part range stays uniform, `[]` is never sent)
 *     and hydrated back into the draft (stored list wins, legacy rows derive);
 *   - the runner machine: each set starts from its own target, a short list
 *     repeats its last value, a long list is clamped to the first N sets, and
 *     a null list keeps the uniform lower bound of `target_reps`.
 *
 * The last describe is the parity guard: the builder preview resolver and the
 * runner seeder must produce identical per-set targets for the same template.
 */
import {
  EXERCISE_DEFAULTS,
  createExerciseDraft,
  createSession,
  hydrateWorkoutDays,
  normalizeRepsInput,
  parseRepsList,
  repsTargetForSet,
  resolveRepsPerSet,
  serializeWorkoutDays,
  stepKey,
  validateExerciseDraft,
  type ApiWorkoutDay,
  type ExerciseLibraryItem,
  type FlowExercise,
  type PlanDayDraft,
  type PlanExerciseDraft,
} from "@bashgino/domain";

const item: ExerciseLibraryItem = {
  id: "ex-1",
  canonical_name: "Barbell Bench Press",
  localized_name: "پرس سینه هالتر",
};

function exercise(overrides: Partial<PlanExerciseDraft> = {}): PlanExerciseDraft {
  return { ...createExerciseDraft(item), ...overrides };
}

function day(exercises: PlanExerciseDraft[]): PlanDayDraft {
  return {
    key: "day-1",
    name: "روز سینه",
    collapsed: false,
    weekday: 0,
    scheduledDate: null,
    exercises,
  };
}

function apiDay(rows: Record<string, unknown>[]): ApiWorkoutDay {
  return {
    id: "day-1",
    day_number: 1,
    name: "روز اول",
    order_index: 1,
    weekday: 0,
    scheduled_date: null,
    exercises: rows.map((row, index) => ({
      exercise: "ex-1",
      exercise_name: "پرس سینه",
      order_index: index + 1,
      target_sets: 3,
      target_reps: "10-12",
      rest_interval_seconds: 90,
      ...row,
    })) as ApiWorkoutDay["exercises"],
  };
}

function flow(overrides: Partial<FlowExercise> = {}): FlowExercise {
  return {
    exerciseId: "ex-1",
    name: "پرس سینه",
    canonicalName: "Bench Press",
    frames: [],
    targetSets: 3,
    reps: "10-12",
    durationSeconds: null,
    restSeconds: 0,
    instructions: "",
    weightKg: null,
    ...overrides,
  };
}

const stepReps = (state: ReturnType<typeof createSession>) =>
  state.steps.map((step) => state.reps[stepKey(step)]);

describe("card #43 · target_reps_list write contract", () => {
  it("serializes an explicit per-set list", () => {
    const payload = serializeWorkoutDays([
      day([exercise({ reps: "10-12", repsList: [12, 10, 8] })]),
    ]);

    expect(payload[0]?.exercises[0]?.target_reps_list).toEqual([12, 10, 8]);
  });

  it("adopts a pyramid typed in the reps box (Persian digits too)", () => {
    const typed = serializeWorkoutDays([
      day([exercise({ reps: "12-10-8", repsList: null })]),
    ]);
    const persian = serializeWorkoutDays([
      day([exercise({ reps: "۱۲–۱۰–۸", repsList: null })]),
    ]);

    expect(typed[0]?.exercises[0]?.target_reps_list).toEqual([12, 10, 8]);
    expect(persian[0]?.exercises[0]?.target_reps_list).toEqual([12, 10, 8]);
  });

  it("keeps a two-part range uniform — never a one-entry list", () => {
    const payload = serializeWorkoutDays([
      day([exercise({ reps: "10-12", repsList: null })]),
    ]);

    expect(payload[0]?.exercises[0]?.target_reps_list).toBeNull();
  });

  it("sends null (never []) for an empty list or garbage", () => {
    const empty = serializeWorkoutDays([
      day([exercise({ reps: "12-10-8", repsList: [] })]),
    ]);
    const garbage = serializeWorkoutDays([
      day([exercise({ reps: "خیلی زیاد", repsList: null })]),
    ]);

    // An empty explicit list falls back to the reps text, which is a pyramid.
    expect(empty[0]?.exercises[0]?.target_reps_list).toEqual([12, 10, 8]);
    expect(garbage[0]?.exercises[0]?.target_reps_list).toBeNull();
    expect(garbage[0]?.exercises[0]?.target_reps).toBe(EXERCISE_DEFAULTS.reps);
  });
});

describe("card #43 · target_reps_list hydration", () => {
  it("copies a stored list and ignores target_reps when it disagrees", () => {
    const hydrated = hydrateWorkoutDays([
      apiDay([{ target_reps: "10-12", target_reps_list: [12, 10, 8] }]),
    ]);

    expect(hydrated[0]?.exercises[0]?.repsList).toEqual([12, 10, 8]);
  });

  it("derives a list from target_reps for legacy rows", () => {
    const hydrated = hydrateWorkoutDays([apiDay([{ target_reps: "12-10-8" }])]);

    expect(hydrated[0]?.exercises[0]?.repsList).toEqual([12, 10, 8]);
  });

  it("opens a range or garbage as uniform without crashing", () => {
    const hydrated = hydrateWorkoutDays([
      apiDay([
        { target_reps: "10-12", target_reps_list: null },
        { target_reps: "خیلی زیاد" },
        // Defensive: the API contract says array-or-null, but a bad shape must
        // still open the editor rather than throw.
        { target_reps: "8-10", target_reps_list: "oops" as unknown as number[] },
      ]),
    ]);

    expect(hydrated[0]?.exercises.map((row) => row.repsList)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("round-trips a stored list through serialize → hydrate → serialize", () => {
    const stored = serializeWorkoutDays([
      day([exercise({ reps: "10-12", repsList: [12, 10, 8] })]),
    ]);
    const again = serializeWorkoutDays(hydrateWorkoutDays(stored));

    expect(again).toEqual(stored);
  });
});

describe("card #43 · runner seeds each set from target_reps_per_set", () => {
  it("uses [12, 10, 8] for three sets", () => {
    const state = createSession([flow({ targetSets: 3, repsPerSet: [12, 10, 8] })]);

    expect(stepReps(state)).toEqual([12, 10, 8]);
  });

  it("repeats the last value when the list is shorter than the set count", () => {
    const state = createSession([flow({ targetSets: 5, repsPerSet: [12, 10, 8] })]);

    expect(stepReps(state)).toEqual([12, 10, 8, 8, 8]);
  });

  it("clamps a list longer than the set count to its first N entries", () => {
    const state = createSession([
      flow({ targetSets: 2, repsPerSet: [12, 10, 8, 6] }),
    ]);

    expect(stepReps(state)).toEqual([12, 10]);
  });

  it("falls back to the uniform lower bound for a null/absent list", () => {
    const nullList = createSession([
      flow({ targetSets: 3, reps: "8-12", repsPerSet: null }),
    ]);
    const absent = createSession([flow({ targetSets: 3, reps: "8-12" })]);

    expect(stepReps(nullList)).toEqual([8, 8, 8]);
    expect(stepReps(absent)).toEqual([8, 8, 8]);
  });

  it("ignores garbage entries instead of seeding 0/NaN", () => {
    const state = createSession([
      flow({
        targetSets: 3,
        reps: "10-12",
        repsPerSet: [0, Number.NaN, 1000, 12, 10] as number[],
      }),
    ]);

    // 0 / NaN / 1000 are dropped; the valid entries still seed the sets.
    expect(stepReps(state)).toEqual([12, 10, 10]);
    expect(repsTargetForSet("10-12", [0, Number.NaN], 2)).toBe(10);
  });

  it("counts sets from one even if the caller asks for set zero", () => {
    expect(repsTargetForSet("10-12", [12, 10, 8], 0)).toBe(12);
    expect(repsTargetForSet("10-12", [12, 10, 8], 1)).toBe(12);
  });
});

describe("card #43 · pyramid validation copy", () => {
  it("names the pyramid example without changing the rule", () => {
    // A valid pyramid still passes…
    expect(validateExerciseDraft(exercise({ reps: "12-10-8" })).reps).toBeUndefined();
    // …and the rejection copy now teaches the scheme (web parity).
    const error = validateExerciseDraft(exercise({ reps: "12 تا 10" })).reps;
    expect(error).toContain("هرم");
    expect(error).toContain("۱۲-۱۰-۸");
  });
});

describe("card #43 · builder preview and runner agree", () => {
  it("resolves identical per-set targets for the same template", () => {
    const reps = "10-12";
    const repsList = [12, 10, 8];
    const sets = 5;

    const preview = resolveRepsPerSet(reps, repsList, sets);
    const state = createSession([
      flow({ targetSets: sets, reps, repsPerSet: [...repsList] }),
    ]);

    expect(stepReps(state)).toEqual(preview);
    expect(preview).toEqual([12, 10, 8, 8, 8]);
  });

  it("parses the same text the builder previews", () => {
    expect(parseRepsList(normalizeRepsInput("۱۲-۱۰-۸"))).toEqual([12, 10, 8]);
    expect(parseRepsList("10-12")).toBeNull();
  });
});
