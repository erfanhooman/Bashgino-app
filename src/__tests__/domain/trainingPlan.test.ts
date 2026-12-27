import {
  EXERCISE_DEFAULTS,
  buildTemplatePayload,
  createDay,
  createExerciseDraft,
  hydrateWorkoutDays,
  isRepsValueValid,
  newSupersetGroup,
  normaliseScheduleDays,
  normalizeRepsInput,
  serializeWorkoutDays,
  supersetGroupsOf,
  supersetLetter,
  supersetPosition,
  validateDraft,
  validateExerciseDraft,
  validateWorkoutDays,
  type ApiWorkoutExercise,
  type ExerciseLibraryItem,
  type PlanDayDraft,
  type PlanExerciseDraft,
} from "@bashgino/domain";

const item: ExerciseLibraryItem = {
  id: "ex-1",
  canonical_name: "Barbell Bench Press",
  localized_name: "پرس سینه هالتر",
  primary_muscles: [{ id: "m1", canonical_name: "Chest", localized_name_fa: "سینه" }],
  equipment: [{ id: "e1", canonical_name: "Barbell", localized_name_fa: "هالتر" }],
};

function exercise(overrides: Partial<PlanExerciseDraft> = {}): PlanExerciseDraft {
  return { ...createExerciseDraft(item), ...overrides };
}

function day(overrides: Partial<PlanDayDraft> = {}): PlanDayDraft {
  return {
    key: "day-1",
    name: "سینه و پشت بازو",
    collapsed: false,
    weekday: 0,
    exercises: [exercise()],
    ...overrides,
  };
}

describe("training plan contract", () => {
  it("derives day_number and order_index from array position", () => {
    const days = [day({ name: "اول" }), day({ key: "day-2", name: "دوم", weekday: 1 })];
    const payload = serializeWorkoutDays(days);

    expect(payload.map((row) => row.day_number)).toEqual([1, 2]);
    expect(payload.map((row) => row.order_index)).toEqual([1, 2]);
    // Days are positional: the first day trains on Saturday whatever it is called.
    expect(payload.map((row) => row.weekday)).toEqual([0, 1]);
    expect(payload[0]?.name).toBe("اول");
  });

  it("keeps the serialized exercise shape the API validates", () => {
    const payload = serializeWorkoutDays([day()]);
    expect(payload[0]?.exercises[0]).toMatchObject({
      exercise: "ex-1",
      order_index: 1,
      target_sets: EXERCISE_DEFAULTS.sets,
      target_reps: EXERCISE_DEFAULTS.reps,
      rest_interval_seconds: EXERCISE_DEFAULTS.restSeconds,
    });
  });

  it("falls back to the default rep range instead of sending an invalid one", () => {
    const payload = serializeWorkoutDays([day({ exercises: [exercise({ reps: "خیلی زیاد" })] })]);
    expect(payload[0]?.exercises[0]?.target_reps).toBe(EXERCISE_DEFAULTS.reps);
  });

  it("defaults a new exercise row to reps mode, not timed mode", () => {
    // A legacy/new row carries no duration: the editor must open on the rep
    // target and the runner must not arm a countdown for it.
    expect(exercise().durationSeconds).toBeNull();
  });

  it("validates the timed window and swaps the rep grammar for a duration", () => {
    expect(validateExerciseDraft(exercise({ durationSeconds: 0 })).durationSeconds).toBeTruthy();
    expect(validateExerciseDraft(exercise({ durationSeconds: 3601 })).durationSeconds).toBeTruthy();
    expect(validateExerciseDraft(exercise({ durationSeconds: 1 })).durationSeconds).toBeUndefined();
    expect(validateExerciseDraft(exercise({ durationSeconds: 3600 })).durationSeconds).toBeUndefined();

    // A plank has no rep target, so an unparsable rep string is not an error…
    expect(
      validateExerciseDraft(exercise({ durationSeconds: 45, reps: "خیلی زیاد" })).reps,
    ).toBeUndefined();
    // …but clearing the duration hands the row back to the rep rules.
    expect(validateExerciseDraft(exercise({ durationSeconds: null, reps: "خیلی زیاد" })).reps).toBeTruthy();
  });

  it("serializes a timed row as target_duration_seconds and sends null when cleared", () => {
    const timed = serializeWorkoutDays([day({ exercises: [exercise({ durationSeconds: 45 })] })]);
    expect(timed[0]?.exercises[0]?.target_duration_seconds).toBe(45);

    const cleared = serializeWorkoutDays([day({ exercises: [exercise({ durationSeconds: null })] })]);
    expect(cleared[0]?.exercises[0]?.target_duration_seconds).toBeNull();
  });

  it("hydrates target_duration_seconds and keeps legacy rows in reps mode", () => {
    const hydrated = hydrateWorkoutDays([
      {
        id: "d1",
        day_number: 1,
        name: "روز اول",
        order_index: 1,
        weekday: 0,
        exercises: [
          {
            exercise: "ex-1",
            exercise_name: "Plank",
            order_index: 1,
            target_sets: 3,
            target_reps: "10-12",
            target_duration_seconds: 60,
            rest_interval_seconds: 90,
          },
          {
            // A row stored before timed work existed: the key is absent.
            exercise: "ex-2",
            exercise_name: "Squat",
            order_index: 2,
            target_sets: 3,
            target_reps: "8-10",
            rest_interval_seconds: 120,
          } as unknown as ApiWorkoutExercise,
        ],
      },
    ]);

    expect(hydrated[0]?.exercises[0]?.durationSeconds).toBe(60);
    expect(hydrated[0]?.exercises[1]?.durationSeconds).toBeNull();
  });

  it("round-trips duration through serialize → hydrate → serialize", () => {
    const stored = serializeWorkoutDays([
      day({ exercises: [exercise({ durationSeconds: 45 }), exercise({ durationSeconds: null })] }),
    ]);
    const again = serializeWorkoutDays(hydrateWorkoutDays(stored));

    expect(again[0]?.exercises[0]?.target_duration_seconds).toBe(45);
    expect(again[0]?.exercises[1]?.target_duration_seconds).toBeNull();
    expect(again).toEqual(stored);
  });

  it("rejects out-of-range prescriptions", () => {
    const validation = validateWorkoutDays([
      day({ exercises: [exercise({ sets: 0, restSeconds: 9999, rpe: 12 })] }),
    ]);
    expect(validation.valid).toBe(false);
    expect(Object.keys(validation.exercises)).toHaveLength(1);
    const [errors] = Object.values(validation.exercises);
    expect(errors).toMatchObject({
      sets: expect.any(String),
      restSeconds: expect.any(String),
      rpe: expect.any(String),
    });
  });

  it("requires content only when the plan is being assigned", () => {
    const empty = [day({ exercises: [] })];
    expect(validateWorkoutDays(empty).valid).toBe(true);
    expect(validateWorkoutDays(empty, { requireContent: true }).valid).toBe(false);
  });

  it("refuses two days on the same weekday in weekly mode", () => {
    const validation = validateWorkoutDays([
      day({ key: "a", name: "روز الف", weekday: 2 }),
      day({ key: "b", name: "روز ب", weekday: 2 }),
    ]);
    expect(validation.form.schedule).toContain("دوشنبه");
  });

  it("accepts any weekday combination in flexible mode", () => {
    const validation = validateWorkoutDays(
      [day({ key: "a", weekday: 2 }), day({ key: "b", weekday: 2 })],
      { scheduleMode: "FLEXIBLE" },
    );
    expect(validation.valid).toBe(true);
    expect(validation.form.schedule).toBeUndefined();
  });

  it("normalises Persian digits and dashes in reps", () => {
    expect(normalizeRepsInput("۱۰–۱۲")).toBe("10-12");
    expect(isRepsValueValid("۸-۱۲")).toBe(true);
    expect(isRepsValueValid("8 تا 12")).toBe(false);
  });

  it("assigns a free weekday to a new day", () => {
    const first = createDay([]);
    const second = createDay([first]);
    expect(first.weekday).toBe(0);
    expect(second.weekday).toBe(1);
    expect(second.name).toBe("یکشنبه");
  });

  it("validates the whole draft for assignment", () => {
    const draft = {
      clientId: "",
      name: "",
      goal: "",
      customGoal: "",
      startDate: "",
      durationWeeks: 0,
      scheduleMode: "WEEKLY" as const,
      days: [],
    };
    const validation = validateDraft(draft, "ACTIVE");
    expect(validation.valid).toBe(false);
    expect(validation.form.clientId).toBeTruthy();
    expect(validation.form.name).toBeTruthy();
    expect(validation.form.durationWeeks).toBeTruthy();
  });

  it("hydrates stored days with expanded or bare exercise references", () => {
    const hydrated = hydrateWorkoutDays([
      {
        id: "d1",
        day_number: 1,
        name: "روز اول",
        order_index: 1,
        weekday: 0,
        exercises: [
          {
            exercise: { id: "ex-9", canonical_name: "Squat", localized_name: "اسکوات" },
            order_index: 1,
            target_sets: 4,
            target_reps: "6-8",
            rest_interval_seconds: 120,
          },
          {
            exercise: "ex-10",
            exercise_name: "Deadlift",
            order_index: 2,
            target_sets: 3,
            target_reps: "5",
            rest_interval_seconds: 150,
          },
        ],
      },
    ]);

    expect(hydrated[0]?.exercises.map((row) => row.name)).toEqual(["اسکوات", "Deadlift"]);
    expect(hydrated[0]?.exercises[1]?.exerciseId).toBe("ex-10");
    expect(hydrated[0]?.exercises[0]?.sets).toBe(4);
  });
});

describe("card #42 · superset contract", () => {
  it("serializes superset_group and keeps solo rows null", () => {
    const group = newSupersetGroup();
    const payload = serializeWorkoutDays([
      day({
        exercises: [
          exercise({ key: "a", supersetGroup: group }),
          exercise({ key: "b", supersetGroup: group }),
          exercise({ key: "c" }),
        ],
      }),
    ]);

    expect(payload[0]?.exercises.map((row) => row.superset_group)).toEqual([group, group, null]);
  });

  it("writes the exact key the web hydrator reads", () => {
    // Parity with `frontend/src/lib/trainingBuilder.ts`: the web reads
    // `exercise.superset_group`, so a camelCase payload would silent-strip.
    // Card #168: a real superset needs a contiguous pair.
    const payload = serializeWorkoutDays([
      day({
        exercises: [
          exercise({ key: "a", supersetGroup: "ss-parity" }),
          exercise({ key: "b", supersetGroup: "ss-parity" }),
        ],
      }),
    ]);
    const row = payload[0]?.exercises[0] as unknown as Record<string, unknown>;

    expect(row).toHaveProperty("superset_group", "ss-parity");
    expect(row).not.toHaveProperty("supersetGroup");
  });

  it("truncates an over-long id to the API's 36 characters", () => {
    const long = `ss-${"x".repeat(60)}`;
    const payload = serializeWorkoutDays([
      day({
        exercises: [
          exercise({ key: "a", supersetGroup: long }),
          exercise({ key: "b", supersetGroup: long }),
        ],
      }),
    ]);

    expect(payload[0]?.exercises[0]?.superset_group).toHaveLength(36);
    expect(payload[0]?.exercises[0]?.superset_group).toBe(long.slice(0, 36));
  });

  it("clears singleton and scattered superset ids (contiguous-block invariant)", () => {
    const solo = serializeWorkoutDays([
      day({ exercises: [exercise({ key: "a", supersetGroup: "ss-single" })] }),
    ]);
    expect(solo[0]?.exercises[0]?.superset_group).toBeNull();
    const scattered = serializeWorkoutDays([
      day({
        exercises: [
          exercise({ key: "a", supersetGroup: "ss-split" }),
          exercise({ key: "b" }),
          exercise({ key: "c", supersetGroup: "ss-split" }),
        ],
      }),
    ]);
    expect(scattered[0]?.exercises.map((row) => row.superset_group)).toEqual([null, null, null]);
  });

  it("round-trips groups through serialize → hydrate → serialize", () => {
    const group = newSupersetGroup();
    const stored = serializeWorkoutDays([
      day({
        exercises: [
          exercise({ key: "a", supersetGroup: group }),
          exercise({ key: "b", supersetGroup: group }),
          exercise({ key: "c" }),
        ],
      }),
    ]);

    const hydrated = hydrateWorkoutDays(stored);
    expect(hydrated[0]?.exercises.map((row) => row.supersetGroup)).toEqual([group, group, null]);
    expect(serializeWorkoutDays(hydrated)).toEqual(stored);
  });

  it("hydrates legacy rows as solo and ignores an empty id", () => {
    const hydrated = hydrateWorkoutDays([
      {
        day_number: 1,
        name: "روز اول",
        order_index: 1,
        exercises: [
          {
            // Stored before supersets existed: the key is absent.
            exercise: "ex-1",
            order_index: 1,
            target_sets: 3,
            target_reps: "10",
            rest_interval_seconds: 90,
          },
          {
            exercise: "ex-2",
            order_index: 2,
            target_sets: 3,
            target_reps: "10",
            rest_interval_seconds: 90,
            superset_group: "",
          },
          {
            exercise: "ex-3",
            order_index: 3,
            target_sets: 3,
            target_reps: "10",
            rest_interval_seconds: 90,
            superset_group: "ss-legacy",
          },
        ],
      },
    ]);

    // Card #168: a lone stored id is cleared (no superset of one).
    expect(hydrated[0]?.exercises.map((row) => row.supersetGroup)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("builds first-appearance group order and A/B/C positions", () => {
    const first = newSupersetGroup();
    const second = newSupersetGroup();
    const subject = day({
      exercises: [
        exercise({ key: "a", supersetGroup: first }),
        exercise({ key: "b" }),
        exercise({ key: "c", supersetGroup: second }),
        exercise({ key: "d", supersetGroup: first }),
      ],
    });

    expect(supersetGroupsOf(subject)).toEqual([first, second]);
    expect(supersetPosition(subject, first, "a")).toBe(1);
    expect(supersetPosition(subject, first, "d")).toBe(2);
    expect(supersetPosition(subject, first, "missing")).toBe(0);
    expect(supersetLetter(1)).toBe("A");
    expect(supersetLetter(2)).toBe("B");
    expect(supersetLetter(0)).toBe("");
  });
});

describe("flexible schedule parity (#91)", () => {
  it("creates a dateless, weekday-free day in FLEXIBLE mode", () => {
    const created = createDay([], "FLEXIBLE");
    expect(created.weekday).toBeNull();
    expect("scheduledDate" in created).toBe(false);
  });

  it("serializes free days as null (even if a stored weekday lingers) — no date field", () => {
    const payload = serializeWorkoutDays(
      [day({ weekday: null }), day({ key: "day-2", weekday: 2 })],
      "FLEXIBLE",
    );

    expect(payload[0]?.weekday).toBeNull();
    expect(payload[1]?.weekday).toBeNull();
    expect(payload[0] && "scheduled_date" in payload[0]).toBe(false);
  });

  it("normalises days on mode switch: flex clears weekdays, weekly fills unique ones", () => {
    const cleared = normaliseScheduleDays(
      [day({ weekday: 2, name: "دوشنبه" }), day({ key: "day-2", weekday: 4, name: "روز پا" })],
      "FLEXIBLE",
    );
    expect(cleared.map((row) => row.weekday)).toEqual([null, null]);
    // Auto weekday name becomes positional; a coach-given name stays.
    expect(cleared[0]?.name).toBe("روز 1");
    expect(cleared[1]?.name).toBe("روز پا");

    const filled = normaliseScheduleDays(
      [day({ weekday: null }), day({ key: "day-2", weekday: 0 }), day({ key: "day-3", weekday: 0 })],
      "WEEKLY",
    );
    expect(filled.map((row) => row.weekday)).toEqual([1, 0, 2]);
  });

  it("requires a weekday on every day in WEEKLY before validating", () => {
    const result = validateWorkoutDays([day({ name: "روز بی‌روز", weekday: null })], {
      scheduleMode: "WEEKLY",
    });
    expect(result.valid).toBe(false);
    expect(result.form.schedule).toContain("باید به یک روز هفته اختصاص پیدا کند");
  });

  it("does not clash on weekdays in FLEXIBLE and keeps weekly positional slots", () => {
    const result = validateWorkoutDays(
      [
        day({ weekday: 0 }),
        day({ key: "day-2", weekday: 0 }),
        day({ key: "day-3", weekday: null }),
      ],
      { scheduleMode: "FLEXIBLE" },
    );

    expect(result.valid).toBe(true);
    expect(result.form.schedule).toBeUndefined();

    const weekly = serializeWorkoutDays(
      [day({ weekday: null }), day({ key: "day-2", weekday: 4 })],
      "WEEKLY",
    );
    expect(weekly[0]?.weekday).toBe(0);
    expect(weekly[1]?.weekday).toBe(4);
  });

  it("hydrates an absent weekday as a free day in FLEXIBLE mode", () => {
    const hydrated = hydrateWorkoutDays(
      [
        {
          day_number: 1,
          name: "روز آزاد",
          order_index: 1,
          weekday: null,
          exercises: [],
        },
      ],
      "FLEXIBLE",
    );

    expect(hydrated[0]?.weekday).toBeNull();
  });

  it("builds a template payload with the chosen mode and no date field", () => {
    const payload = buildTemplatePayload(
      { name: "برنامه آزاد", goal: "GENERAL", customGoal: "", description: "" },
      [day({ weekday: null })],
      "FLEXIBLE",
    );

    expect(payload.schedule_mode).toBe("FLEXIBLE");
    expect(payload.days[0]?.weekday).toBeNull();
    expect(payload.days[0] && "scheduled_date" in payload.days[0]).toBe(false);
  });
});
