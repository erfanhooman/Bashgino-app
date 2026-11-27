/**
 * Mobile screen half of card #43 — per-set rep schemes.
 *
 * The domain contract is pinned in `domain/repsScheme.test.ts`; this suite
 * rides the three surfaces a coach/trainee actually sees:
 *
 *   - the runner maps `target_reps_per_set` onto the flow and shows set 1/2/3
 *     as 12/10/8, while a uniform range and a timed row keep their old shape;
 *   - the pre-session overview appends every set's target, and a timed row
 *     keeps its countdown value instead;
 *   - the builder row teaches the pyramid syntax (placeholder) and previews
 *     the resolved per-set list, but never for a timed row.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SessionScreen from "@/app/session/[dayId]";
import WorkoutDayScreen from "@/app/workout/[dayId]";
import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { ltrIsolate } from "@/components/ui/text";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useClients, usePlanTemplate, useWorkoutDay } from "@/hooks/queries";
import { useSessionMachine } from "@/hooks/useSessionMachine";
import { messageFromBody } from "@/services/api/client";
import { ThemeProvider } from "@/theme";
import {
  createSession,
  stepKey,
  type FlowExercise,
} from "@bashgino/domain";
import type { PlanTemplate, TrainingPlanDay } from "@bashgino/types";

const mockParams: { current: Record<string, string> } = { current: {} };

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), replace: jest.fn(), push: jest.fn() },
  useLocalSearchParams: () => mockParams.current,
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock("expo-haptics", () => ({
  impactAsync: jest.fn(),
  notificationAsync: jest.fn(),
  ImpactFeedbackStyle: { Light: "light", Medium: "medium" },
  NotificationFeedbackType: { Success: "success" },
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/useRequireRole", () => ({ useRequireRole: jest.fn() }));

jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

jest.mock("@/hooks/queries", () => ({
  useWorkoutDay: jest.fn(),
  usePlanTemplate: jest.fn(),
  useClients: jest.fn(),
}));

jest.mock("@/hooks/useSessionMachine", () => ({ useSessionMachine: jest.fn() }));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(() => ({
    data: { images: {}, names: {} },
    isLoading: false,
    isError: false,
  })),
}));

jest.mock("@/services/api/endpoints", () => ({
  completeWorkout: jest.fn(),
  getTrainingPlanDetail: jest.fn(),
  updateTrainingPlan: jest.fn(),
  getPlanTemplates: jest.fn(),
  createPlanTemplate: jest.fn(),
  updatePlanTemplate: jest.fn(),
  setPlanTemplateAssignments: jest.fn(),
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

let queryClient: QueryClient;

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

const renderScreen = (ui: React.ReactElement) => render(<Providers>{ui}</Providers>);

function row(overrides: Record<string, unknown> = {}) {
  return {
    id: "row-1",
    exercise: "ex-1",
    exercise_name: "پرس سینه",
    alternative_exercise: null,
    order_index: 1,
    target_sets: 3,
    target_reps: "10-12",
    target_reps_list: null,
    target_reps_per_set: null,
    superset_group: null,
    target_duration_seconds: null,
    target_weight_kg: null,
    previous_actual_weight_kg: null,
    target_rpe: null,
    rest_interval_seconds: 0,
    tempo: null,
    coach_instructions: null,
    ...overrides,
  };
}

function planDay(overrides: Record<string, unknown> = {}): TrainingPlanDay {
  return {
    id: "day-1",
    day_number: 1,
    name: "روز اول",
    description: null,
    order_index: 1,
    weekday: 0,
    scheduled_date: null,
    exercises: [row()],
    ...overrides,
  } as unknown as TrainingPlanDay;
}

function queryStub<T>(data: T) {
  return {
    data,
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  };
}

function stubWorkoutDay(day: TrainingPlanDay) {
  jest.mocked(useWorkoutDay).mockReturnValue(
    queryStub({ day, plan: { name: "برنامه قدرتی" }, session: null }) as unknown as ReturnType<
      typeof useWorkoutDay
    >,
  );
}

/**
 * A faithful machine stand-in: the real `createSession` seeds per-set reps, so
 * this stub proves the screen handed the payload across, not that the test can
 * copy a number out of its own fixture.
 */
function machineStub(flow: FlowExercise[], stepIndex: number, phase: "work" | "rest" | "finish" = "work") {
  const state = createSession(flow);
  const index = Math.min(stepIndex, Math.max(state.steps.length - 1, 0));
  const currentStep = state.steps[index] ?? null;
  const nextStep = state.steps[index + 1] ?? null;
  const exerciseAt = (step: typeof currentStep) => (step ? flow[step.exerciseIndex] ?? null : null);
  const currentExercise = exerciseAt(currentStep);

  return {
    state: {
      ...state,
      stepIndex: index,
      phase,
      completed: {},
      restRemaining: phase === "rest" ? 30 : 0,
      restTotal: phase === "rest" ? 30 : 0,
      workRemaining: currentExercise?.durationSeconds ?? 0,
      running: Boolean(currentExercise?.durationSeconds),
    },
    exercises: flow,
    currentStep,
    currentExercise,
    nextStep,
    nextExercise: exerciseAt(nextStep),
    isTimed: Boolean(currentExercise?.durationSeconds),
    currentReps: currentStep ? state.reps[stepKey(currentStep)] ?? 10 : 10,
    currentWeight: currentExercise?.weightKg ?? 0,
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

const pyramid = ltrIsolate("۱۲ · ۱۰ · ۸");

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  jest.clearAllMocks();
  mockParams.current = { dayId: "day-1" };

  jest.mocked(useExerciseCatalogueSlice).mockReturnValue({
    data: { images: {}, names: {} },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useExerciseCatalogueSlice>);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

describe("card #43 · runner shows the pyramid set by set", () => {
  it.each([
    [0, "۱۲"],
    [1, "۱۰"],
    [2, "۸"],
  ])("seeds set %i with the matching target", async (index, expected) => {
    stubWorkoutDay(
      planDay({
        exercises: [row({ target_reps_per_set: [12, 10, 8] })],
      }),
    );
    jest
      .mocked(useSessionMachine)
      .mockImplementation(((flow: FlowExercise[]) =>
        machineStub(flow, index)) as unknown as typeof useSessionMachine);

    const view = await renderScreen(<SessionScreen />);
    expect(await view.findByText(expected)).toBeTruthy();

    const flow = jest.mocked(useSessionMachine).mock.calls[0]?.[0] as FlowExercise[];
    expect(flow[0]?.repsPerSet).toEqual([12, 10, 8]);
  });

  it("shows the per-set list as one chip", async () => {
    stubWorkoutDay(
      planDay({
        exercises: [row({ target_reps_per_set: [12, 10, 8] })],
      }),
    );
    jest
      .mocked(useSessionMachine)
      .mockImplementation(((flow: FlowExercise[]) =>
        machineStub(flow, 0)) as unknown as typeof useSessionMachine);

    await renderScreen(<SessionScreen />);

    expect(await screen.findByText(`${pyramid} تکرار`)).toBeTruthy();
  });

  it("keeps a uniform range unchanged", async () => {
    stubWorkoutDay(
      planDay({
        exercises: [row({ target_reps: "10-12", target_reps_per_set: null })],
      }),
    );
    jest
      .mocked(useSessionMachine)
      .mockImplementation(((flow: FlowExercise[]) =>
        machineStub(flow, 0)) as unknown as typeof useSessionMachine);

    const view = await renderScreen(<SessionScreen />);

    expect(await view.findByText("۱۰-۱۲ تکرار")).toBeTruthy();
    expect(view.getByText("۱۰")).toBeTruthy();
    expect(view.queryByText(pyramid)).toBeNull();
  });

  it("lets a timed row's countdown win — no per-set display", async () => {
    stubWorkoutDay(
      planDay({
        exercises: [
          row({
            target_reps: "12-10-8",
            target_reps_list: [12, 10, 8],
            target_reps_per_set: [12, 10, 8],
            target_duration_seconds: 45,
          }),
        ],
      }),
    );
    jest
      .mocked(useSessionMachine)
      .mockImplementation(((flow: FlowExercise[]) =>
        machineStub(flow, 0)) as unknown as typeof useSessionMachine);

    const view = await renderScreen(<SessionScreen />);

    expect(await view.findByText("۴۵ ثانیه")).toBeTruthy();
    expect(view.queryByText(`${pyramid} تکرار`)).toBeNull();
    expect(view.queryByText("تکرار انجام‌شده")).toBeNull();
  });
});

describe("card #43 · session overview lists per-set targets", () => {
  it("appends the pyramid list to the row summary", async () => {
    stubWorkoutDay(
      planDay({
        exercises: [row({ target_reps_per_set: [12, 10, 8] })],
      }),
    );

    await renderScreen(<WorkoutDayScreen />);

    expect(await screen.findByText(/۱۲ · ۱۰ · ۸/)).toBeTruthy();
  });

  it("keeps a timed row on seconds and hides the list", async () => {
    stubWorkoutDay(
      planDay({
        exercises: [
          row({
            target_reps: "12-10-8",
            target_reps_list: [12, 10, 8],
            target_reps_per_set: [12, 10, 8],
            target_duration_seconds: 45,
          }),
        ],
      }),
    );

    await renderScreen(<WorkoutDayScreen />);

    expect(await screen.findByText(/۴۵ ثانیه/)).toBeTruthy();
    expect(screen.queryByText(/۱۲ · ۱۰ · ۸/)).toBeNull();
  });
});

describe("card #43 · builder teaches and previews the pyramid", () => {
  const template = (overrides: Record<string, unknown> = {}): PlanTemplate =>
    ({
      id: "tpl-1",
      organization: "org-1",
      name: "برنامه قدرتی",
      description: null,
      goal: "STRENGTH",
      schedule_mode: "WEEKLY",
      day_count: 1,
      exercise_count: 1,
      assigned_count: 0,
      is_ready: true,
      can_manage: true,
      days: [
        {
          id: "day-1",
          day_number: 1,
          name: "روز الف",
          description: null,
          order_index: 1,
          weekday: 0,
          scheduled_date: null,
          exercises: [row()],
        },
      ],
      assignments: [],
      created_at: "2026-11-01T00:00:00Z",
      updated_at: "2026-11-01T00:00:00Z",
      ...overrides,
    }) as unknown as PlanTemplate;

  async function openRow(plan: PlanTemplate) {
    jest
      .mocked(usePlanTemplate)
      .mockReturnValue(queryStub(plan) as unknown as ReturnType<typeof usePlanTemplate>);
    jest
      .mocked(useClients)
      .mockReturnValue(queryStub([]) as unknown as ReturnType<typeof useClients>);
    mockParams.current = { id: "tpl-1" };

    const view = await renderScreen(<TrainingBuilderScreen />);
    await view.findByText("برنامه قدرتی");
    await fireEvent.press(view.getByRole("button", { name: "روز الف — باز کردن" }));
    await fireEvent.press(view.getByRole("button", { name: "جزئیات حرکت" }));
    return view;
  }

  it("shows the pyramid placeholder and previews resolved targets", async () => {
    const view = await openRow(template());

    expect(await view.findByPlaceholderText("8-12 یا 12-10-8")).toBeTruthy();

    // A uniform range stays quiet; typing a pyramid reveals one target per set.
    expect(view.queryByText(pyramid)).toBeNull();
    await fireEvent.changeText(view.getByDisplayValue("10-12"), "12-10-8");
    expect(await view.findByText(pyramid)).toBeTruthy();

    await fireEvent.changeText(view.getByDisplayValue("12-10-8"), "10-12");
    expect(view.queryByText(pyramid)).toBeNull();
  });

  it("never previews a timed row", async () => {
    const view = await openRow(
      template({
        days: [
          {
            id: "day-1",
            day_number: 1,
            name: "روز الف",
            description: null,
            order_index: 1,
            weekday: 0,
            scheduled_date: null,
            exercises: [
              row({
                target_reps: "12-10-8",
                target_reps_list: [12, 10, 8],
                target_duration_seconds: 45,
              }),
            ],
          },
        ],
      }),
    );

    expect(await view.findByDisplayValue("45")).toBeTruthy();
    expect(view.queryByText(pyramid)).toBeNull();
  });
});

describe("card #43 · invalid target lists", () => {
  it("keeps the backend's 400 envelope a Persian banner message (no crash)", () => {
    // The API's exception handler always sets message_fa/messages before
    // field_errors, and client.ts prefers that top-level copy. The banner is
    // Persian and actionable; it is the general validation message, not the
    // field-specific reason (reported in the handoff).
    const message = messageFromBody(
      {
        error: {
          code: "VALIDATION_ERROR",
          message: "Validation failed for one or more fields.",
          message_fa: "اعتبارسنجی مقادیر فرم با خطا مواجه شد.",
          messages: {
            en: "Validation failed for one or more fields.",
            fa: "اعتبارسنجی مقادیر فرم با خطا مواجه شد.",
          },
          field_errors: {
            target_reps_list: {
              en: "Rep targets must be whole numbers between 1 and 999.",
              fa: "اطلاعات وارد شده نامعتبر است.",
            },
          },
        },
      },
      400,
    );

    expect(message).toBe("اعتبارسنجی مقادیر فرم با خطا مواجه شد.");
    expect(message).not.toContain("Rep targets");
  });

  it("falls back to field_errors.target_reps_list when no envelope copy exists", () => {
    const message = messageFromBody(
      {
        error: {
          code: "VALIDATION_ERROR",
          field_errors: {
            target_reps_list: ["اهداف تکرار هر ست باید عدد صحیح بین ۱ تا ۹۹۹ باشد."],
          },
        },
      },
      400,
    );

    expect(message).toBe("اهداف تکرار هر ست باید عدد صحیح بین ۱ تا ۹۹۹ باشد.");
  });
});
