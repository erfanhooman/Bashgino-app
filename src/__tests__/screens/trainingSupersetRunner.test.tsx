/**
 * Mobile half of card #42 — superset cues in the runner.
 *
 * The transitions are pure and pinned in `workoutSession.test.ts`; this suite
 * rides the screen wiring on top of them:
 *
 *   - the day payload's `superset_group` reaches `FlowExercise` (the old map
 *     dropped it, so the runner could never know a block existed);
 *   - the work stage shows the «سوپرست ۱ · B» badge and, after a skipped rest,
 *     the «بدون استراحت · ادامه سوپرست» chip;
 *   - the rest stage badges the next exercise when it belongs to a group;
 *   - the jump list marks every grouped exercise.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SessionScreen from "@/app/session/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay } from "@/hooks/queries";
import { useSessionMachine } from "@/hooks/useSessionMachine";
import { ThemeProvider } from "@/theme";
import { buildSteps, type FlowExercise } from "@bashgino/domain";
import type { TrainingPlanDay } from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ dayId: "day-1" }),
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/queries", () => ({ useWorkoutDay: jest.fn() }));

jest.mock("@/hooks/useSessionMachine", () => ({ useSessionMachine: jest.fn() }));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(() => ({
    data: { images: {}, names: {} },
    isLoading: false,
    isError: false,
  })),
}));

jest.mock("@/services/api/endpoints", () => ({ completeWorkout: jest.fn() }));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function exercise(
  id: string,
  name: string,
  order: number,
  sets: number,
  group: string | null,
) {
  return {
    id: `row-${id}`,
    exercise: id,
    exercise_name: name,
    alternative_exercise: null,
    order_index: order,
    target_sets: sets,
    target_reps: "10",
    superset_group: group,
    target_duration_seconds: null,
    target_weight_kg: null,
    previous_actual_weight_kg: null,
    target_rpe: null,
    rest_interval_seconds: 60,
    tempo: null,
    coach_instructions: null,
  };
}

/** ex-1 solo, ex-2 + ex-3 in one superset. */
const day = {
  id: "day-1",
  day_number: 1,
  name: "روز اول",
  description: null,
  order_index: 1,
  weekday: 0,
  exercises: [
    exercise("ex-1", "پرس سینه", 1, 1, null),
    exercise("ex-2", "اسکوات", 2, 2, "ss-runner"),
    exercise("ex-3", "ددلیفت", 3, 2, "ss-runner"),
  ],
} as unknown as TrainingPlanDay;

type MachineOptions = {
  phase: "work" | "rest" | "finish";
  stepIndex: number;
  restSkipped?: boolean;
  restRemaining?: number;
  restTotal?: number;
};

function machineStub(flow: FlowExercise[], options: MachineOptions) {
  const steps = buildSteps(flow);
  const currentStep = steps[options.stepIndex] ?? null;
  const nextStep = steps[options.stepIndex + 1] ?? null;
  const at = (step: typeof currentStep) =>
    step ? flow[step.exerciseIndex] ?? null : null;

  return {
    state: {
      steps,
      stepIndex: options.stepIndex,
      phase: options.phase,
      completed: {},
      reps: {},
      weights: {},
      restRemaining: options.restRemaining ?? 0,
      restTotal: options.restTotal ?? 0,
      workRemaining: 0,
      running: false,
      restSkipped: options.restSkipped ?? false,
      startedAt: "2026-11-26T10:00:00.000Z",
    },
    exercises: flow,
    currentStep,
    currentExercise: at(currentStep),
    nextStep,
    nextExercise: at(nextStep),
    isTimed: false,
    currentReps: 10,
    currentWeight: 0,
    completedCount: 0,
    progress: 0,
    elapsedSeconds: 60,
    isCurrentCompleted: false,
    log: [],
    confirm: jest.fn(),
    skipSet: jest.fn(),
    previous: jest.fn(),
    skipRest: jest.fn(),
    addRest: jest.fn(),
    adjustReps: jest.fn(),
    adjustWeight: jest.fn(),
    setWeight: jest.fn(),
    toggleTimer: jest.fn(),
    resetTimer: jest.fn(),
    finish: jest.fn(),
    jumpToStep: jest.fn(),
    jumpToExercise: jest.fn(),
  };
}

let queryClient: QueryClient;
let machineOptions: MachineOptions;

function Providers({ children }: { children: ReactNode }) {
  return (
    <SafeAreaProvider initialMetrics={metrics}>
      <ThemeProvider>
        <SnackbarProvider>
          <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
        </SnackbarProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  jest.clearAllMocks();
  machineOptions = { phase: "work", stepIndex: 2, restSkipped: true };

  jest.mocked(useWorkoutDay).mockReturnValue({
    data: { day, plan: { name: "برنامه قدرتی" }, session: null },
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useWorkoutDay>);

  jest.mocked(useExerciseCatalogueSlice).mockReturnValue({
    data: { images: {}, names: {} },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useExerciseCatalogueSlice>);

  jest
    .mocked(useSessionMachine)
    .mockImplementation(((flow: FlowExercise[]) =>
      machineStub(flow, machineOptions)) as unknown as typeof useSessionMachine);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

const renderSession = () => render(<Providers><SessionScreen /></Providers>);

describe("card #42 · runner superset cues", () => {
  it("maps the day payload onto the flow and shows the current round badge + handoff target", async () => {
    const screen = await renderSession();

    // Round-robin steps [solo, A1, B1, A2, B2]: step 2 is B's first leg.
    expect(await screen.findByText("سوپرست ۱ · B")).toBeTruthy();
    // The direct-handoff chip names the same-round partner (A2).
    expect(screen.getByText("سوپرست ۱ · A")).toBeTruthy();

    // The screen handed the machine the stored link.
    const flow = jest.mocked(useSessionMachine).mock.calls[0]?.[0] as FlowExercise[];
    expect(flow.map((row) => row.supersetGroup)).toEqual([null, "ss-runner", "ss-runner"]);
  });

  it("badges the next exercise on the rest screen", async () => {
    machineOptions = { phase: "rest", stepIndex: 0, restRemaining: 60, restTotal: 60 };
    const screen = await renderSession();

    expect(await screen.findByText("حرکت بعدی")).toBeTruthy();
    // ex-2 is the group's first leg.
    expect(screen.getByText("سوپرست ۱ · A")).toBeTruthy();
    expect(screen.getByText("اسکوات")).toBeTruthy();
  });

  it("marks grouped exercises in the jump list", async () => {
    const screen = await renderSession();
    await screen.findByText("سوپرست ۱ · A");

    await fireEvent.press(screen.getByRole("button", { name: "فهرست حرکات" }));

    // Both group members appear again in the jump list (work stage + list row).
    expect((await screen.findAllByText("سوپرست ۱ · B")).length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText("سوپرست ۱ · A").length).toBeGreaterThanOrEqual(2);
    // The solo row stays bare.
    expect(screen.queryByText("سوپرست ۱ · C")).toBeNull();
  });
});
