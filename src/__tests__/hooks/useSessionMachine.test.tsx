/**
 * Card #47 — the hook binding applies a carried seed exactly once.
 *
 * The pure transitions are pinned in the domain suite; this file proves the
 * React binding opens on the right step, arms a timed step without confirming
 * anything, and that a later render never reseeds (the URL must not fight a
 * live session).
 */
import { act, renderHook } from "@testing-library/react-native";

import { useSessionMachine } from "@/hooks/useSessionMachine";
import {
  buildSteps,
  firstStepIndexOf,
  stepKey,
  type FlowExercise,
} from "@bashgino/domain";

function exercise(overrides: Partial<FlowExercise> = {}): FlowExercise {
  return {
    exerciseId: "ex-1",
    name: "پرس سینه",
    canonicalName: "Bench Press",
    frames: [],
    targetSets: 2,
    reps: "10",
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

describe("card #47 · useSessionMachine seed", () => {
  it("seeds the completed union and starts at the first incomplete step", async () => {
    const exercises = [exercise({ targetSets: 3 })];
    const { result } = await renderHook(() =>
      useSessionMachine(exercises, { initialCompleted: { "0:1": true, "0:2": true } }),
    );

    expect(result.current.state.completed).toEqual({ "0:1": true, "0:2": true });
    expect(result.current.state.stepIndex).toBe(2);
    expect(result.current.state.phase).toBe("work");
    expect(result.current.completedCount).toBe(2);
    expect(result.current.currentStep).toEqual({ exerciseIndex: 0, setNumber: 3 });
    // Seeding is not a confirm: no rest, no phantom completion beyond the seed.
    expect(result.current.state.restRemaining).toBe(0);
    expect(result.current.state.restSkipped).toBe(false);
  });

  it("lets an explicit start-at-exercise win over the resume point", async () => {
    const exercises = [
      exercise({ exerciseId: "a", targetSets: 2 }),
      exercise({ exerciseId: "b", targetSets: 2 }),
    ];
    const steps = buildSteps(exercises);
    const { result } = await renderHook(() =>
      useSessionMachine(exercises, {
        initialCompleted: { "0:1": true },
        initialStepIndex: firstStepIndexOf(steps, 1),
      }),
    );

    expect(result.current.state.stepIndex).toBe(2);
    expect(result.current.currentExercise?.exerciseId).toBe("b");
    // The incomplete set of exercise A is still carried, not cleared.
    expect(result.current.state.completed).toEqual({ "0:1": true });
  });

  it("arms a timed resume step without counting it done", async () => {
    const exercises = [
      exercise({ exerciseId: "a", targetSets: 1, durationSeconds: null }),
      exercise({ exerciseId: "b", targetSets: 1, durationSeconds: 45 }),
    ];
    const { result } = await renderHook(() =>
      useSessionMachine(exercises, {
        initialCompleted: { "0:1": true },
        initialStepIndex: 1,
      }),
    );

    expect(result.current.state.phase).toBe("work");
    expect(result.current.state.stepIndex).toBe(1);
    expect(result.current.state.running).toBe(true);
    expect(result.current.state.workRemaining).toBe(45);
    expect(result.current.completedCount).toBe(1);
  });

  it("opens the finish screen when the whole attempt is already carried", async () => {
    const exercises = [exercise({ exerciseId: "a", targetSets: 2 })];
    const steps = buildSteps(exercises);
    const completed: Record<string, true> = {};
    for (const step of steps) completed[stepKey(step)] = true;

    const { result } = await renderHook(() =>
      useSessionMachine(exercises, { initialCompleted: completed }),
    );

    expect(result.current.state.phase).toBe("finish");
    expect(result.current.state.stepIndex).toBe(steps.length);
    expect(result.current.currentStep).toBeNull();
    expect(result.current.completedCount).toBe(steps.length);
  });

  it("unions a live confirm with the seed and never reseeds on rerender", async () => {
    const exercises = [exercise({ targetSets: 2 })];
    const seed = { initialCompleted: { "0:1": true } };
    const { result, rerender } = await renderHook(
      ({ tick }: { tick: number }) => {
        void tick;
        return useSessionMachine(exercises, seed);
      },
      { initialProps: { tick: 0 } },
    );

    expect(result.current.state.stepIndex).toBe(1);
    await act(async () => {
      result.current.confirm();
    });
    expect(result.current.state.completed).toEqual({ "0:1": true, "0:2": true });
    expect(result.current.log).toHaveLength(2);

    // A later render must not rewind the live session to the URL seed.
    await act(async () => {
      rerender({ tick: 1 });
    });
    expect(result.current.state.completed).toEqual({ "0:1": true, "0:2": true });
  });
});
