/**
 * Card #47 — the checklist ⇄ runner transport, in the pure domain.
 *
 * These tests pin the wire contract the web `sessionSync` module speaks:
 * a tick expands to all of an exercise's sets, the `done` URL round-trips,
 * stale/malformed keys are dropped, and submit always maps the steps once
 * (seed ∪ confirms, no duplicates, runner-edited values winning).
 */
import {
  buildSessionLog,
  buildSteps,
  completedFromExerciseIds,
  createSession,
  decodeDone,
  encodeDone,
  exerciseProgressFromCompleted,
  firstIncompleteStepIndex,
  sessionReducer,
  stepKey,
  stepsForExercise,
  type FlowExercise,
  type SessionAction,
  type SessionState,
} from "@bashgino/domain";

function exercise(overrides: Partial<FlowExercise> = {}): FlowExercise {
  return {
    exerciseId: "ex-1",
    name: "پرس سینه",
    canonicalName: "Bench Press",
    frames: [],
    targetSets: 3,
    reps: "10-12",
    repsPerSet: null,
    supersetGroup: null,
    durationSeconds: null,
    restSeconds: 60,
    instructions: "",
    weightKg: null,
    previousWeightKg: null,
    ...overrides,
  };
}

const run = (state: SessionState, actions: SessionAction[], exercises: FlowExercise[]) =>
  actions.reduce((current, action) => sessionReducer(current, action, exercises), state);

describe("card #47 · checklist seed primitives", () => {
  const exercises = [
    exercise({ exerciseId: "a", targetSets: 3 }),
    exercise({ exerciseId: "b", targetSets: 2 }),
  ];
  const steps = buildSteps(exercises);

  it("returns the steps of one exercise in flow order", () => {
    expect(stepsForExercise(steps, 0)).toEqual([
      { exerciseIndex: 0, setNumber: 1 },
      { exerciseIndex: 0, setNumber: 2 },
      { exerciseIndex: 0, setNumber: 3 },
    ]);
    expect(stepsForExercise(steps, 1)).toEqual([
      { exerciseIndex: 1, setNumber: 1 },
      { exerciseIndex: 1, setNumber: 2 },
    ]);
    expect(stepsForExercise(steps, 7)).toEqual([]);
  });

  it("finds the first incomplete step, and steps.length when all are done", () => {
    expect(firstIncompleteStepIndex(steps, {})).toBe(0);
    expect(firstIncompleteStepIndex(steps, { "0:1": true, "0:2": true })).toBe(2);
    expect(firstIncompleteStepIndex(steps, { "0:1": true, "0:2": false })).toBe(1);
    const all: Record<string, true> = {};
    for (const step of steps) all[stepKey(step)] = true;
    expect(firstIncompleteStepIndex(steps, all)).toBe(steps.length);
  });

  it("expands a ticked exercise into every one of its steps", () => {
    expect(completedFromExerciseIds(["a"], exercises, steps)).toEqual({
      "0:1": true,
      "0:2": true,
      "0:3": true,
    });
    expect(completedFromExerciseIds(["a", "b"], exercises, steps)).toHaveProperty("1:2");
    expect(completedFromExerciseIds(["gone"], exercises, steps)).toEqual({});
  });

  it("re-keys a carried exercise id after a plan edit and drops removed rows", () => {
    // The old day was [a, b]; b is still prescribed but now sits at index 0.
    const edited = [exercise({ exerciseId: "b", targetSets: 2 })];
    const editedSteps = buildSteps(edited);
    expect(completedFromExerciseIds(["b"], edited, editedSteps)).toEqual({
      "0:1": true,
      "0:2": true,
    });
    // "a" was removed from the plan — its mark contributes nothing.
    expect(completedFromExerciseIds(["a"], edited, editedSteps)).toEqual({});
  });

  it("reports done / partial / none per exercise", () => {
    expect(exerciseProgressFromCompleted(steps, {}, 0)).toEqual({
      completed: 0,
      total: 3,
      state: "none",
    });
    expect(exerciseProgressFromCompleted(steps, { "0:1": true }, 0)).toEqual({
      completed: 1,
      total: 3,
      state: "partial",
    });
    expect(exerciseProgressFromCompleted(steps, { "0:1": true, "0:2": true, "0:3": true }, 0))
      .toEqual({ completed: 3, total: 3, state: "done" });
  });
});

describe("card #47 · done URL codec", () => {
  const exercises = [
    exercise({ exerciseId: "a", targetSets: 3 }),
    exercise({ exerciseId: "b", targetSets: 2 }),
  ];

  it("round-trips exercise-major and ignores malformed tokens", () => {
    const raw = "1:2,0:2,0:1, nope ,1:0,0:4,9:1,0:1";
    const decoded = decodeDone(raw, exercises);
    expect(decoded).toEqual({ "0:1": true, "0:2": true, "1:2": true });
    expect(encodeDone(decoded)).toBe("0:1,0:2,1:2");
    expect(decodeDone(encodeDone(decoded), exercises)).toEqual(decoded);
  });

  it("percent-decodes values, because the param may arrive raw or encoded", () => {
    expect(decodeDone("0%3A1%2C1%3A2", exercises)).toEqual({
      "0:1": true,
      "1:2": true,
    });
  });

  it("clamps set numbers to the current row and the 50-set machine cap", () => {
    const long = [exercise({ exerciseId: "long", targetSets: 80 })];
    expect(decodeDone("0:50", long)).toEqual({ "0:50": true });
    expect(decodeDone("0:51", long)).toEqual({});
    // A plan edit that shrank the row drops the sets it no longer has.
    expect(decodeDone("0:3", exercises)).toEqual({ "0:3": true });
    expect(decodeDone("0:4", exercises)).toEqual({});
    expect(decodeDone("", exercises)).toEqual({});
    expect(decodeDone(null, exercises)).toEqual({});
  });
});

describe("card #47 · submit maps the steps once", () => {
  it("seeds, confirms and logs the union — no duplicate rows, runner values win", () => {
    const exercises = [
      exercise({ targetSets: 3, reps: "10", weightKg: 40, restSeconds: 0 }),
    ];

    // A checklist/exit carry: the first two sets were already confirmed.
    let state: SessionState = {
      ...createSession(exercises),
      completed: { "0:1": true, "0:2": true },
    };
    expect(Object.keys(state.completed)).toHaveLength(2);

    // Resume at the third set, edit the reps, confirm it.
    state = run(
      state,
      [{ type: "jumpTo", index: 2 }, { type: "adjustReps", delta: 2 }, { type: "confirm" }],
      exercises,
    );
    const log = buildSessionLog(state, exercises);
    expect(log.map((row) => row.set_number)).toEqual([1, 2, 3]);
    expect(log).toHaveLength(3);
    // Seeded sets keep their defaults; the runner-edited set keeps its value.
    expect(log[0]).toMatchObject({ set_number: 1, actual_reps: 10, actual_weight_kg: 40 });
    expect(log[2]).toMatchObject({ set_number: 3, actual_reps: 12 });

    // Confirming an already-seeded set again is still one row in the payload.
    state = run(state, [{ type: "jumpTo", index: 0 }, { type: "confirm" }], exercises);
    const afterRepeat = buildSessionLog(state, exercises);
    expect(afterRepeat).toHaveLength(3);
    expect(afterRepeat.filter((row) => row.set_number === 1)).toHaveLength(1);
  });

  it("never logs a skipped set", () => {
    const exercises = [exercise({ targetSets: 2, restSeconds: 0 })];
    let state = createSession(exercises);
    state = run(state, [{ type: "confirm" }, { type: "skipSet" }], exercises);
    const log = buildSessionLog(state, exercises);
    expect(log).toHaveLength(1);
    expect(log[0]?.set_number).toBe(1);
  });
});

describe("card #47 · parity fixture (checklist ticks vs carried done URL)", () => {
  // A(3 sets, pyramid) + B(2 sets) in one superset, then a timed C. The web
  // design asks for "2 exercises 3+2 sets" plus a timed row, which is
  // arithmetically impossible in two rows; A/B carry the 3+2 and C the timer.
  const GROUP = "ss-parity";
  const exercises = [
    exercise({
      exerciseId: "a",
      name: "پرس سینه",
      targetSets: 3,
      reps: "8-12",
      repsPerSet: [12, 10, 8],
      supersetGroup: GROUP,
      weightKg: 60,
      restSeconds: 0,
    }),
    exercise({
      exerciseId: "b",
      name: "اسکوات",
      targetSets: 2,
      reps: "10",
      supersetGroup: GROUP,
      weightKg: 80,
      restSeconds: 0,
    }),
    exercise({
      exerciseId: "c",
      name: "پلانک",
      targetSets: 1,
      reps: "0",
      durationSeconds: 45,
      weightKg: null,
      restSeconds: 0,
    }),
  ];
  const steps = buildSteps(exercises);
  const base = createSession(exercises, "2026-11-26T10:00:00.000Z");

  /**
   * The web runner's submit map (all steps, per-step `is_completed` flag). The
   * mobile domain codec filters to the completed union; the parity assertion
   * compares that union. The web's skipped rows are called out separately
   * because both surfaces must agree on what counts as done, even while the
   * web payload also carries `is_completed: false` rows today.
   */
  const webRows = (state: SessionState) =>
    steps.map((step) => {
      const item = exercises[step.exerciseIndex];
      const key = stepKey(step);
      const isCompleted = Boolean(state.completed[key]);
      const setWeight = state.weights[key];
      return {
        exercise_id: item?.exerciseId ?? "",
        set_number: step.setNumber,
        actual_reps: isCompleted && !item?.durationSeconds ? state.reps[key] ?? null : null,
        actual_weight_kg: isCompleted
          ? setWeight !== undefined && setWeight !== null
            ? setWeight
            : item?.weightKg ?? null
          : null,
        actual_duration_seconds:
          isCompleted && item?.durationSeconds ? item.durationSeconds : null,
        is_completed: isCompleted,
      };
    });

  it("tick-expansion and URL round-trip produce the identical completed union", () => {
    const ticked = completedFromExerciseIds(["a", "b", "c"], exercises, steps);
    const carried = decodeDone(encodeDone(ticked), exercises);
    expect(carried).toEqual(ticked);
    expect(Object.keys(carried)).toHaveLength(6);
  });

  it("both codecs submit the same completed rows, in the same order and count", () => {
    const completed = decodeDone(
      encodeDone(completedFromExerciseIds(["a", "b", "c"], exercises, steps)),
      exercises,
    );
    const state: SessionState = { ...base, completed };

    const mobile = buildSessionLog(state, exercises);
    const web = webRows(state).filter((row) => row.is_completed);

    expect(mobile).toEqual(web);
    expect(mobile).toHaveLength(6);
    // Pyramid targets survive the transport per set.
    // Card #168 round-robin order: A1(12) → B1(10) → A2(10) → B2(10) → A3(8) → C.
    expect(mobile.slice(0, 5).map((row) => row.actual_reps)).toEqual([12, 10, 10, 10, 8]);
    // The timed row carries duration, never reps.
    expect(mobile[5]).toMatchObject({
      exercise_id: "c",
      actual_reps: null,
      actual_duration_seconds: 45,
    });
  });

  it("a set skipped in the runner is absent from both completed unions", () => {
    const completed = decodeDone(
      encodeDone(completedFromExerciseIds(["a", "b", "c"], exercises, steps)),
      exercises,
    );
    delete completed["1:2"]; // B's second set was skipped
    const state: SessionState = { ...base, completed };

    const mobile = buildSessionLog(state, exercises);
    const webRowsAll = webRows(state);
    const webCompleted = webRowsAll.filter((row) => row.is_completed);

    expect(mobile).toEqual(webCompleted);
    expect(mobile).toHaveLength(5);
    expect(
      mobile.some((row) => row.exercise_id === "b" && row.set_number === 2),
    ).toBe(false);
    // The web's payload still carries the skipped row as `is_completed: false`
    // today; this is the one submit-shape difference, pinned so a web fix or a
    // mobile regression shows up here.
    expect(webRowsAll).toHaveLength(6);
    expect(webRowsAll[3]).toMatchObject({
      exercise_id: "b",
      set_number: 2,
      is_completed: false,
    });
  });
});
