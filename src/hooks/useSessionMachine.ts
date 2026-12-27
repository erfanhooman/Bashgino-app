import { useCallback, useEffect, useMemo, useReducer, useState } from "react";

import {
  buildSessionLog,
  completedCountOf,
  createSession,
  currentExerciseOf,
  currentRepsOf,
  currentWeightOf,
  currentStepOf,
  elapsedSecondsOf,
  firstIncompleteStepIndex,
  firstStepIndexOf,
  nextStepOf,
  progressOf,
  sessionReducer,
  stepKey,
  type FlowExercise,
  type SessionAction,
  type SessionState,
} from "@bashgino/domain";

/** Optional seed carried by the overview checklist (`done` / `start` params). */
export interface SessionSeed {
  /**
   * Pre-completed step keys (`exerciseIndex:setNumber`). Applied as a union —
   * nothing is confirmed at mount, so no rest and no phantom PR input.
   */
  initialCompleted?: Record<string, boolean | undefined> | null;
  /**
   * Explicit `start=ex:<i>` target. Omitted/null = the first incomplete step;
   * when every step is already complete the runner opens finish (web parity).
   */
  initialStepIndex?: number | null;
  /** Per-step weights restored from a resumed draft (card #161). */
  initialWeights?: Record<string, number> | null;
  /** Per-step reps restored from a resumed draft (card #161). */
  initialReps?: Record<string, number> | null;
  /** Draft start timestamp — the session clock derives from this. */
  startedAt?: string | null;
}

/**
 * React binding for the pure session machine.
 *
 * The reducer owns every transition; this hook only supplies the once-a-second
 * tick and the derived values the screen renders. Keeping the timer here (and
 * not in the screen) means a re-render cannot reset the countdown.
 *
 * A seed (card #47) is applied exactly once, where the reducer is created:
 * `createSession` builds the reps/weights defaults, the completed union is
 * overlaid, and `jumpTo` arms the resume step through the same transition a
 * manual jump uses. That is the single code path — no confirm is synthesized.
 */
export function useSessionMachine(exercises: FlowExercise[], seed?: SessionSeed) {
  const initial = useMemo(() => {
    const base = createSession(exercises, seed?.startedAt ?? undefined);
    if (!seed) return base;

    // Only steps the current prescription still has are seeded; a stale key
    // from an older plan edit is ignored instead of corrupting progress.
    const completed: Record<string, true> = {};
    for (const step of base.steps) {
      if (seed.initialCompleted?.[stepKey(step)]) completed[stepKey(step)] = true;
    }
    const reps: Record<string, number> = { ...base.reps };
    for (const step of base.steps) {
      const value = seed.initialReps?.[stepKey(step)];
      if (typeof value === "number" && Number.isFinite(value)) reps[stepKey(step)] = value;
    }
    const weights: Record<string, number> = { ...base.weights };
    for (const step of base.steps) {
      const value = seed.initialWeights?.[stepKey(step)];
      if (typeof value === "number" && Number.isFinite(value)) weights[stepKey(step)] = value;
    }
    const seeded: SessionState = {
      ...base,
      completed,
      reps,
      weights,
    };

    const requested = seed.initialStepIndex;
    const requestedIndex =
      requested !== undefined && requested !== null && Number.isInteger(requested)
        ? requested
        : firstIncompleteStepIndex(base.steps, completed);
    // A fully carried attempt opens the finish screen (card #47 parity: the web
    // runner does the same), so it can be submitted without replaying a set.
    if (requestedIndex >= base.steps.length) {
      return {
        ...seeded,
        stepIndex: base.steps.length,
        phase: "finish" as const,
        running: false,
        workRemaining: 0,
        restRemaining: 0,
        restSkipped: false,
      };
    }
    const target = Math.max(0, requestedIndex);
    return sessionReducer(seeded, { type: "jumpTo", index: target }, exercises);
  }, [exercises, seed]);
  const [state, dispatch] = useReducer(
    (current: SessionState, action: SessionAction) => sessionReducer(current, action, exercises),
    initial,
  );
  const [now, setNow] = useState(() => Date.now());

  // One interval for the whole session: rest counts down, timed work counts down,
  // and the elapsed clock follows the same beat.
  useEffect(() => {
    if (state.phase === "finish") return;
    const active = state.phase === "rest" || state.running;
    const timer = setInterval(() => {
      setNow(Date.now());
      if (active) dispatch({ type: "tick" });
    }, 1000);
    return () => clearInterval(timer);
  }, [state.phase, state.running]);

  const confirm = useCallback(() => dispatch({ type: "confirm" }), []);
  const skipSet = useCallback(() => dispatch({ type: "skipSet" }), []);
  const previous = useCallback(() => dispatch({ type: "previous" }), []);
  const skipRest = useCallback(() => dispatch({ type: "skipRest" }), []);
  const addRest = useCallback((seconds: number) => dispatch({ type: "addRest", seconds }), []);
  const adjustReps = useCallback((delta: number) => dispatch({ type: "adjustReps", delta }), []);
  const adjustWeight = useCallback((delta: number) => dispatch({ type: "adjustWeight", delta }), []);
  const setWeight = useCallback((weight: number) => dispatch({ type: "setWeight", weight }), []);
  const toggleTimer = useCallback(() => dispatch({ type: "toggleTimer" }), []);
  const resetTimer = useCallback(() => dispatch({ type: "resetTimer" }), []);
  const finish = useCallback(() => dispatch({ type: "finish" }), []);

  const currentExercise = currentExerciseOf(state, exercises);
  const currentStep = currentStepOf(state);
  const next = nextStepOf(state);
  const nextExercise = next ? exercises[next.exerciseIndex] ?? null : null;

  const jumpToStep = useCallback((stepIndex: number) => dispatch({ type: "jumpTo", index: stepIndex }), []);
  const jumpToExercise = useCallback(
    (exerciseIndex: number) => dispatch({ type: "jumpTo", index: firstStepIndexOf(state.steps, exerciseIndex) }),
    [state.steps],
  );

  return {
    state,
    exercises,
    currentStep,
    currentExercise,
    nextStep: next,
    nextExercise,
    isTimed: Boolean(currentExercise?.durationSeconds),
    currentReps: currentRepsOf(state),
    currentWeight: currentWeightOf(state, exercises),
    completedCount: completedCountOf(state),
    progress: progressOf(state),
    elapsedSeconds: elapsedSecondsOf(state, now),
    isCurrentCompleted: currentStep ? Boolean(state.completed[stepKey(currentStep)]) : false,
    log: buildSessionLog(state, exercises),
    confirm,
    skipSet,
    previous,
    skipRest,
    addRest,
    adjustReps,
    adjustWeight,
    setWeight,
    toggleTimer,
    resetTimer,
    finish,
    jumpToStep,
    jumpToExercise,
  };
}
