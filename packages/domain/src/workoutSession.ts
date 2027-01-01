/**
 * Guided-workout state machine.
 *
 * Lifted from the web session player (`frontend/src/hooks/useWorkoutSession.ts`)
 * and made pure so the same transitions run on both platforms and can be tested
 * without a renderer or a timer.
 *
 * The flow is a flat list of sets, and every transition goes through the
 * reducer — that is what keeps the countdown and the visible step from
 * disagreeing:
 *
 *   work ──confirm──▶ rest ──0s / skip──▶ next work ──…──▶ finish
 *
 * A timed set arms its countdown on entry and confirms itself at zero; a rep set
 * waits for the trainee. Rest auto-starts after each completed set.
 */

export interface FlowExercise {
  exerciseId: string;
  name: string;
  canonicalName: string;
  /** Ordered illustrations: [start, peak, …]. */
  frames: string[];
  targetSets: number;
  reps: string;
  /**
   * One rep target per set (card #43), e.g. [12, 10, 8]. Null/absent = uniform:
   * every set uses the lower bound of `reps`. Short lists repeat their last
   * value; a list longer than the set count contributes only its first N.
   */
  repsPerSet?: number[] | null;
  /**
   * Superset link: exercises sharing one id are one block. Null/absent = solo.
   * Opaque — the runner only compares ids, it never parses them.
   */
  supersetGroup?: string | null;
  durationSeconds: number | null;
  /** Per-set timed targets (card #169); null = uniform `durationSeconds`. */
  durationPerSet?: number[] | null;
  restSeconds: number;
  instructions: string;
  weightKg: number | null;
  previousWeightKg?: number | null;
}

export interface FlowStep {
  exerciseIndex: number;
  setNumber: number;
}

export type SessionPhase = "work" | "rest" | "finish";

export interface SessionState {
  steps: FlowStep[];
  stepIndex: number;
  phase: SessionPhase;
  completed: Record<string, true>;
  reps: Record<string, number>;
  weights: Record<string, number>;
  restRemaining: number;
  restTotal: number;
  workRemaining: number;
  running: boolean;
  /**
   * The last confirm moved straight to work because the next step stayed in
   * the same real superset. The work screen shows the "no rest" chip from it;
   * any other transition clears it.
   */
  restSkipped: boolean;
  startedAt: string;
}

export type SessionAction =
  | { type: "tick" }
  | { type: "confirm" }
  | { type: "skipSet" }
  | { type: "previous" }
  | { type: "skipRest" }
  | { type: "addRest"; seconds: number }
  | { type: "adjustReps"; delta: number }
  | { type: "adjustWeight"; delta: number }
  | { type: "setWeight"; weight: number }
  | { type: "toggleTimer" }
  | { type: "resetTimer" }
  | { type: "jumpTo"; index: number }
  | { type: "finish" };

export function stepKey(step: FlowStep): string {
  return `${step.exerciseIndex}:${step.setNumber}`;
}

/** Lower bound of a rep target ("8-12" → 8); 10 when the coach left it blank. */
export function repsFromTarget(target: string | null | undefined): number {
  const match = String(target ?? "").match(/\d+/);
  const value = match ? Number(match[0]) : 10;
  return Math.min(99, Math.max(1, value));
}

/**
 * The editable rep target for one set (card #43).
 *
 * A stored per-set scheme wins: set 1 takes the first value, a short list
 * repeats its last value, and a list longer than the set count is clamped to
 * its first N entries. Without a scheme every set starts at the uniform lower
 * bound, so a `null` payload behaves exactly like a legacy row.
 */
export function repsTargetForSet(
  reps: string | null | undefined,
  repsPerSet: number[] | null | undefined,
  setNumber: number,
): number {
  const clean = (repsPerSet ?? []).filter(
    (item) => Number.isInteger(item) && item >= 1 && item <= 999,
  );
  if (clean.length > 0) {
    return clean[Math.min(Math.max(1, setNumber), clean.length) - 1] as number;
  }
  return repsFromTarget(reps);
}

/**
 * Card #168: supersets run in rounds, not exercise-major.
 *
 * A contiguous run of 2+ rows sharing `supersetGroup` is interleaved by set
 * number (`A1 → B1 → A2 → B2`); members with fewer sets drop out of later
 * rounds. Solo rows stay set-major. The catalog cap mirrors the API (1..50).
 */
export function buildSteps(exercises: FlowExercise[]): FlowStep[] {
  const steps: FlowStep[] = [];
  const setsOf = (exercise: FlowExercise | undefined) =>
    Math.max(1, Math.min(exercise?.targetSets || 1, 50));
  let index = 0;
  while (index < exercises.length) {
    const group = exercises[index]?.supersetGroup;
    let end = index + 1;
    if (group) {
      while (end < exercises.length && exercises[end]?.supersetGroup === group) end += 1;
    }
    const count = end - index;
    if (!group || count < 2) {
      const sets = setsOf(exercises[index]);
      for (let setNumber = 1; setNumber <= sets; setNumber += 1) {
        steps.push({ exerciseIndex: index, setNumber });
      }
      index += 1;
      continue;
    }
    const members = Array.from({ length: count }, (_, offset) => index + offset);
    const maxSets = Math.max(...members.map((member) => setsOf(exercises[member])));
    for (let round = 1; round <= maxSets; round += 1) {
      members.forEach((member) => {
        if (setsOf(exercises[member]) >= round) {
          steps.push({ exerciseIndex: member, setNumber: round });
        }
      });
    }
    index = end;
  }
  return steps;
}

/** The session-list sheet takes an *exercise* index; the machine takes a *step* index. */
export function firstStepIndexOf(steps: FlowStep[], exerciseIndex: number): number {
  const index = steps.findIndex((step) => step.exerciseIndex === exerciseIndex);
  return index < 0 ? 0 : index;
}

/** Every step of one exercise, in flow order (card #47). */
export function stepsForExercise(steps: FlowStep[], exerciseIndex: number): FlowStep[] {
  return steps.filter((step) => step.exerciseIndex === exerciseIndex);
}

/**
 * Index of the first step that is not in `completed` — the resume point after a
 * checklist or an earlier runner visit. `steps.length` means every set is
 * already done; the caller then starts at 0 (the design's all-done behaviour).
 */
export function firstIncompleteStepIndex(
  steps: FlowStep[],
  completed: Record<string, boolean | undefined>,
): number {
  const index = steps.findIndex((step) => !completed[stepKey(step)]);
  return index < 0 ? steps.length : index;
}

/**
 * Expand per-exercise checklist ticks into the completed-step union (card #47).
 *
 * Exercise ids — not indices — are the identity: reordering a plan keeps the
 * marks, and an id that no longer appears in the prescription simply contributes
 * nothing (a stale key is dropped, never mis-marked onto another exercise).
 */
export function completedFromExerciseIds(
  exerciseIds: Iterable<string>,
  exercises: FlowExercise[],
  steps: FlowStep[],
): Record<string, true> {
  const wanted = new Set(exerciseIds);
  const completed: Record<string, true> = {};
  for (const step of steps) {
    const exercise = exercises[step.exerciseIndex];
    if (exercise && wanted.has(exercise.exerciseId)) {
      completed[stepKey(step)] = true;
    }
  }
  return completed;
}

export type ExerciseProgressState = "done" | "partial" | "none";

export interface ExerciseProgress {
  completed: number;
  total: number;
  state: ExerciseProgressState;
}

/**
 * Per-exercise badge state from one completed map — the mobile counterpart of
 * the web's `exerciseProgress` (card #47). A partially confirmed exercise is
 * `partial`, never `done`, so a resumed checklist does not claim more than the
 * trainee actually logged.
 */
export function exerciseProgressFromCompleted(
  steps: FlowStep[],
  completed: Record<string, boolean | undefined>,
  exerciseIndex: number,
): ExerciseProgress {
  const own = stepsForExercise(steps, exerciseIndex);
  const total = Math.max(1, own.length);
  const done = own.filter((step) => completed[stepKey(step)]).length;
  if (done <= 0) return { completed: 0, total, state: "none" };
  if (done >= total) return { completed: done, total, state: "done" };
  return { completed: done, total, state: "partial" };
}

const DONE_TOKEN = /^(\d+):(\d+)$/;

/**
 * Encode a completed map into the `done` URL param (card #47): comma-joined
 * `exerciseIndex:setNumber` pairs in flow order. Index-based keeps the URL
 * short; `decodeDone` re-validates every token against the prescription it is
 * opened with, so a set that no longer exists is dropped.
 */
export function encodeDone(completed: Record<string, boolean | undefined>): string {
  const parsed: FlowStep[] = [];
  for (const key of Object.keys(completed)) {
    if (!completed[key]) continue;
    const match = DONE_TOKEN.exec(key);
    if (!match) continue;
    parsed.push({ exerciseIndex: Number(match[1]), setNumber: Number(match[2]) });
  }
  parsed.sort(
    (a, b) => a.exerciseIndex - b.exerciseIndex || a.setNumber - b.setNumber,
  );
  return parsed.map((step) => `${step.exerciseIndex}:${step.setNumber}`).join(",");
}

/**
 * Decode the `done` URL param against the *current* prescription (card #47).
 * Malformed tokens are ignored and every set number is clamped to the
 * exercise's current set count (and the machine's 1..50 cap), so a plan edit
 * can never mark a set that does not exist. The value is percent-decoded here
 * too, so both a raw router param and an encoded link behave the same.
 */
export function decodeDone(
  raw: string | null | undefined,
  exercises: FlowExercise[],
): Record<string, true> {
  let text = String(raw ?? "");
  try {
    text = decodeURIComponent(text);
  } catch {
    // Malformed percent escape: parse the literal text instead of throwing.
  }

  const limits = exercises.map((exercise) =>
    Math.max(1, Math.min(exercise.targetSets || 1, 50)),
  );
  const completed: Record<string, true> = {};
  for (const token of text.split(",")) {
    const match = DONE_TOKEN.exec(token.trim());
    if (!match) continue;
    const exerciseIndex = Number(match[1]);
    const setNumber = Number(match[2]);
    const limit = limits[exerciseIndex];
    if (limit === undefined || setNumber < 1 || setNumber > limit) continue;
    completed[`${exerciseIndex}:${setNumber}`] = true;
  }
  return completed;
}

/**
 * The exercise's superset group, but only when the group is real — two or more
 * rows in this session. A group that shrank to a single row is solo again: the
 * builder hides its chrome and the runner must not treat it as a block.
 */
export function activeSupersetGroupOf(exercises: FlowExercise[], index: number): string | null {
  const group = exercises[index]?.supersetGroup;
  if (!group) return null;
  const members = exercises.filter((exercise) => exercise.supersetGroup === group).length;
  return members >= 2 ? group : null;
}

/** Real superset ids in first-appearance order, for «سوپرست ۱…» labels. */
export function activeSupersetGroups(exercises: FlowExercise[]): string[] {
  const groups: string[] = [];
  for (const exercise of exercises) {
    const group = exercise.supersetGroup;
    if (!group || groups.includes(group)) continue;
    if (exercises.filter((item) => item.supersetGroup === group).length >= 2) {
      groups.push(group);
    }
  }
  return groups;
}

/** 1-based position of an exercise inside its real superset; 0 when solo. */
export function supersetPositionOf(exercises: FlowExercise[], index: number): number {
  const group = activeSupersetGroupOf(exercises, index);
  if (!group) return 0;
  let position = 0;
  for (let cursor = 0; cursor <= index; cursor += 1) {
    if (exercises[cursor]?.supersetGroup === group) position += 1;
  }
  return position;
}

/** Why confirm skips rest: the next step is the same round of the same real superset block. */
export function continuesSuperset(
  exercises: FlowExercise[],
  currentIndex: number,
  nextIndex: number,
  currentSetNumber?: number,
  nextSetNumber?: number,
): boolean {
  const group = activeSupersetGroupOf(exercises, currentIndex);
  if (!group || exercises[nextIndex]?.supersetGroup !== group) return false;
  // Card #168: same-round handoff (`A1 → B1`) skips rest; the round boundary
  // (`B1 → A2`) rests. Callers that cannot know set numbers keep the legacy
  // exercise-level check (unit-level helpers).
  if (currentSetNumber !== undefined && nextSetNumber !== undefined) {
    return currentSetNumber === nextSetNumber;
  }
  return true;
}

/** One timed target for a set (card #169): stored list wins, short lists repeat last. */
export function durationTargetForSet(
  durationSeconds: number | null | undefined,
  durationPerSet: number[] | null | undefined,
  setNumber: number,
): number | null {
  const clean = (durationPerSet ?? []).filter(
    (item) => Number.isInteger(item) && item >= 1 && item <= 3600,
  );
  if (clean.length > 0) {
    return clean[Math.min(Math.max(1, setNumber), clean.length) - 1] as number;
  }
  const base = Math.floor(Number(durationSeconds));
  return Number.isFinite(base) && base > 0 ? Math.min(base, 3600) : null;
}

export function createSession(exercises: FlowExercise[], startedAt?: string): SessionState {
  const steps = buildSteps(exercises);
  const reps: Record<string, number> = {};
  const weights: Record<string, number> = {};
  for (const step of steps) {
    const ex = exercises[step.exerciseIndex];
    reps[stepKey(step)] = repsTargetForSet(ex?.reps, ex?.repsPerSet, step.setNumber);
    weights[stepKey(step)] = ex?.weightKg ?? ex?.previousWeightKg ?? 0;
  }
  const first = exercises[0];
  const firstDuration = first
    ? durationTargetForSet(first.durationSeconds, first.durationPerSet, steps[0]?.setNumber ?? 1)
    : null;
  return {
    steps,
    stepIndex: 0,
    phase: steps.length ? "work" : "finish",
    completed: {},
    reps,
    weights,
    restRemaining: 0,
    restTotal: 0,
    workRemaining: firstDuration ?? 0,
    // A timed first set arms itself on entry, exactly like one reached mid-flow.
    running: Boolean(firstDuration),
    restSkipped: false,
    startedAt: startedAt ?? new Date().toISOString(),
  };
}

function armStep(
  state: SessionState,
  index: number,
  exercises: FlowExercise[],
  restSkipped = false,
): SessionState {
  const target = state.steps[index];
  if (!target) {
    return { ...state, phase: "finish", running: false, workRemaining: 0, restRemaining: 0, restSkipped: false };
  }
  const targetExercise = exercises[target.exerciseIndex];
  const duration = targetExercise
    ? durationTargetForSet(targetExercise.durationSeconds, targetExercise.durationPerSet, target.setNumber)
    : null;
  return {
    ...state,
    stepIndex: index,
    phase: "work",
    workRemaining: duration ?? 0,
    running: Boolean(duration),
    restRemaining: 0,
    restSkipped,
  };
}

function restAfter(state: SessionState, nextIndex: number, restSeconds: number, exercises: FlowExercise[]): SessionState {
  if (restSeconds <= 0) return armStep(state, nextIndex, exercises);
  return {
    ...state,
    phase: "rest",
    restRemaining: restSeconds,
    restTotal: restSeconds,
    running: false,
    restSkipped: false,
  };
}

export function sessionReducer(
  state: SessionState,
  action: SessionAction,
  exercises: FlowExercise[],
): SessionState {
  const current = state.steps[state.stepIndex] ?? null;
  const currentExercise = current ? exercises[current.exerciseIndex] : undefined;
  const currentDuration = current
    ? durationTargetForSet(currentExercise?.durationSeconds, currentExercise?.durationPerSet, current.setNumber)
    : null;
  const isTimed = Boolean(currentDuration);

  switch (action.type) {
    case "tick": {
      if (state.phase === "rest" && state.restRemaining > 0) {
        if (state.restRemaining <= 1) return armStep(state, state.stepIndex + 1, exercises);
        return { ...state, restRemaining: state.restRemaining - 1 };
      }
      if (state.phase === "work" && state.running && state.workRemaining > 0) {
        if (state.workRemaining <= 1) {
          // Timed work confirms itself at zero.
          return sessionReducer(state, { type: "confirm" }, exercises);
        }
        return { ...state, workRemaining: state.workRemaining - 1 };
      }
      return state;
    }

    case "confirm": {
      if (!current) return state;
      const key = stepKey(current);
      const completed = state.completed[key] ? state.completed : { ...state.completed, [key]: true as const };
      const next: SessionState = { ...state, completed, running: false };
      if (state.stepIndex + 1 >= state.steps.length) {
        return { ...next, phase: "finish", workRemaining: 0, restRemaining: 0, restSkipped: false };
      }
      const nextStep = state.steps[state.stepIndex + 1];
      if (
        nextStep &&
        continuesSuperset(
          exercises,
          current.exerciseIndex,
          nextStep.exerciseIndex,
          current.setNumber,
          nextStep.setNumber,
        )
      ) {
        // Same round of a superset: A set r → B set r hands off directly with
        // no rest. Finishing the round's last member (B r → A r+1) rests.
        return armStep(next, state.stepIndex + 1, exercises, true);
      }
      return restAfter(next, state.stepIndex + 1, Math.max(0, currentExercise?.restSeconds ?? 0), exercises);
    }

    case "skipSet":
      return armStep({ ...state, running: false }, state.stepIndex + 1, exercises);

    case "previous":
      if (state.stepIndex === 0) return state;
      return armStep(state, state.stepIndex - 1, exercises);

    case "skipRest":
      return armStep(state, state.stepIndex + 1, exercises);

    case "addRest": {
      const restRemaining = Math.max(0, state.restRemaining + action.seconds);
      return {
        ...state,
        restRemaining,
        restTotal: Math.max(state.restTotal, restRemaining),
      };
    }

    case "adjustReps": {
      if (!current) return state;
      const key = stepKey(current);
      const value = Math.min(99, Math.max(0, (state.reps[key] ?? 10) + action.delta));
      return { ...state, reps: { ...state.reps, [key]: value } };
    }

    case "adjustWeight": {
      if (!current) return state;
      const key = stepKey(current);
      const cur = state.weights ? (state.weights[key] ?? 0) : 0;
      const value = Math.min(999, Math.max(0, Math.round((cur + action.delta) * 10) / 10));
      return { ...state, weights: { ...(state.weights ?? {}), [key]: value } };
    }

    case "setWeight": {
      if (!current) return state;
      const key = stepKey(current);
      const value = Math.min(999, Math.max(0, Math.round(action.weight * 10) / 10));
      return { ...state, weights: { ...(state.weights ?? {}), [key]: value } };
    }

    case "toggleTimer": {
      if (!isTimed) return state;
      if (state.workRemaining <= 0) {
        return { ...state, workRemaining: currentDuration ?? 0, running: true };
      }
      return { ...state, running: !state.running };
    }

    case "resetTimer":
      if (!isTimed) return state;
      return { ...state, workRemaining: currentDuration ?? 0, running: true };

    case "jumpTo": {
      const clamped = Math.min(Math.max(0, action.index), Math.max(0, state.steps.length - 1));
      return armStep(state, clamped, exercises);
    }

    case "finish":
      return {
        ...state,
        phase: "finish",
        running: false,
        workRemaining: 0,
        restRemaining: 0,
        restSkipped: false,
      };

    default:
      return state;
  }
}

// ── Selectors ───────────────────────────────────────────────────────────────

export function currentStepOf(state: SessionState): FlowStep | null {
  return state.steps[state.stepIndex] ?? null;
}

export function currentExerciseOf(state: SessionState, exercises: FlowExercise[]): FlowExercise | null {
  const step = currentStepOf(state);
  return step ? exercises[step.exerciseIndex] ?? null : null;
}

export function nextStepOf(state: SessionState): FlowStep | null {
  return state.steps[state.stepIndex + 1] ?? null;
}

export function completedCountOf(state: SessionState): number {
  return Object.keys(state.completed).length;
}

export function progressOf(state: SessionState): number {
  if (!state.steps.length) return 0;
  return Math.round((completedCountOf(state) / state.steps.length) * 100);
}

export function currentRepsOf(state: SessionState): number {
  const step = currentStepOf(state);
  return step ? state.reps[stepKey(step)] ?? 10 : 10;
}

export function currentWeightOf(state: SessionState, exercises?: FlowExercise[]): number {
  const step = currentStepOf(state);
  if (!step) return 0;
  const key = stepKey(step);
  if (state.weights && state.weights[key] !== undefined) {
    return state.weights[key];
  }
  if (exercises) {
    const ex = exercises[step.exerciseIndex];
    return ex?.weightKg ?? ex?.previousWeightKg ?? 0;
  }
  return 0;
}

/** Seconds since the session started — the header clock. */
export function elapsedSecondsOf(state: SessionState, now: number = Date.now()): number {
  const started = new Date(state.startedAt).getTime();
  if (Number.isNaN(started)) return 0;
  return Math.max(0, Math.floor((now - started) / 1000));
}

export interface LoggedSet {
  exercise_id: string;
  set_number: number;
  actual_reps: number | null;
  actual_weight_kg: number | null;
  actual_duration_seconds: number | null;
  is_completed: true;
}

/**
 * Turn the finished session into the API payload.
 *
 * Only confirmed sets are logged: a skipped set is a set the trainee did not do,
 * and inventing a row for it would corrupt their history and volume totals.
 */
export function buildSessionLog(state: SessionState, exercises: FlowExercise[]): LoggedSet[] {
  return state.steps
    .filter((step) => state.completed[stepKey(step)])
    .map((step) => {
      const exercise = exercises[step.exerciseIndex];
      const timed = Boolean(exercise?.durationSeconds);
      const setWeight = state.weights ? state.weights[stepKey(step)] : undefined;
      return {
        exercise_id: exercise?.exerciseId ?? "",
        set_number: step.setNumber,
        actual_reps: timed ? null : state.reps[stepKey(step)] ?? null,
        actual_weight_kg:
          setWeight !== undefined && setWeight !== null
            ? setWeight
            : exercise?.weightKg ?? null,
        actual_duration_seconds: timed
          ? durationTargetForSet(exercise?.durationSeconds, exercise?.durationPerSet, step.setNumber)
          : null,
        is_completed: true as const,
      };
    });
}
