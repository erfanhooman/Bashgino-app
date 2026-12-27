/**
 * Mobile half of card #64 — timed exercises (`durationSeconds`), attestation only.
 *
 * The domain contract (default null, 1..3600, `target_duration_seconds`) is
 * pinned in `domain/trainingPlan.test.ts`. This suite drives the two editor
 * screens a coach actually uses, because the domain being right says nothing
 * about whether the phone round-trips the value:
 *
 *   - the exercise row shows «N ثانیه» when timed and the rep range otherwise;
 *   - clearing the input returns the row to reps mode (null on the wire);
 *   - save sends `target_duration_seconds` and reopening what was saved renders
 *     the same label — on both the trainee-plan editor and the template builder;
 *   - a legacy row (key absent) opens on the reps UI and saves null;
 *   - rest and tempo ride through the same save untouched.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TrainingBuilderScreen from "@/app/training/builder/[id]";
import TrainingPlanEditorScreen from "@/app/training/plans/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import type { PlanTemplate, TrainingPlan, TrainingPlanDay } from "@bashgino/types";

const mockParams: { current: Record<string, string | undefined> } = { current: {} };

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams.current,
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/useRequireRole", () => ({ useRequireRole: jest.fn() }));

// The utility bar is chrome: it pulls session state and the unread badge,
// neither of which the duration contract depends on.
jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

jest.mock("@/hooks/queries", () => ({
  useClients: jest.fn(),
  usePlanTemplate: jest.fn(),
}));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(() => ({
    data: { images: {}, names: {} },
    isLoading: false,
    isError: false,
  })),
}));

jest.mock("@/services/api/endpoints", () => ({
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

// One client per test: mutations keep a GC timer alive after unmount, so the
// suite must tear the cache down explicitly or Jest never exits.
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

const renderScreen = async (ui: ReactElement) => render(<Providers>{ui}</Providers>);

/**
 * One stored prescription. `target_duration_seconds` is deliberately absent by
 * default: that is the legacy shape every row had before timed work existed.
 */
function storedRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "row-1",
    exercise: "ex-1",
    exercise_name: "پرس سینه",
    order_index: 0,
    target_sets: 3,
    target_reps: "10-12",
    rest_interval_seconds: 90,
    tempo: "",
    coach_instructions: "",
    ...overrides,
  };
}

function storedDay(rows: unknown[]) {
  return {
    id: "day-1",
    day_number: 1,
    name: "روز الف",
    description: null,
    order_index: 0,
    weekday: 0,
    exercises: rows,
  };
}

function template(rows: unknown[] = [storedRow()]): PlanTemplate {
  return {
    id: "tpl-1",
    organization: "org-1",
    name: "برنامه قدرتی",
    description: null,
    goal: "STRENGTH",
    schedule_mode: "WEEKLY",
    day_count: 1,
    exercise_count: rows.length,
    assigned_count: 0,
    is_ready: true,
    can_manage: true,
    days: [storedDay(rows)],
    assignments: [],
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
}

function trainingPlan(rows: unknown[] = [storedRow()]): TrainingPlan {
  return {
    id: "plan-1",
    organization: "org-1",
    client_profile: "c1",
    client_name: "سارا محمدی",
    creator_membership: null,
    creator_name: null,
    name: "برنامه قدرتی",
    description: null,
    goal: "STRENGTH",
    start_date: "2026-11-10",
    end_date: "2026-12-10",
    schedule_mode: "WEEKLY",
    status: "ACTIVE",
    revision_number: 3,
    days: [storedDay(rows)] as unknown as TrainingPlanDay[],
    source_template: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
}

type SavedExercise = {
  exercise: string;
  order_index: number;
  target_sets: number;
  target_reps: string;
  target_duration_seconds: number | null;
  target_duration_list?: number[] | null;
  target_weight_kg: number | null;
  target_rpe: number | null;
  rest_interval_seconds: number;
  tempo: string;
  coach_instructions: string;
};

type SavedDay = {
  name: string;
  day_number: number;
  order_index: number;
  weekday: number;
  exercises: SavedExercise[];
};

/** Feed a save payload back in as the server's stored document. */
function echoDays(days: SavedDay[]): TrainingPlanDay[] {
  return days.map((day, index) => ({
    id: `day-${index + 1}`,
    day_number: day.day_number,
    name: day.name,
    description: null,
    order_index: day.order_index,
    weekday: day.weekday,
    exercises: day.exercises.map((row, rowIndex) => ({
      id: `row-${rowIndex + 1}`,
      exercise: row.exercise,
      exercise_name: "پرس سینه",
      alternative_exercise: null,
      order_index: row.order_index,
      target_sets: row.target_sets,
      target_reps: row.target_reps,
      target_duration_seconds: row.target_duration_seconds,
      target_duration_list: row.target_duration_list ?? null,
      target_weight_kg: row.target_weight_kg,
      target_rpe: row.target_rpe,
      rest_interval_seconds: row.rest_interval_seconds,
      tempo: row.tempo,
      coach_instructions: row.coach_instructions,
    })),
  }));
}

function templateFrom(days: TrainingPlanDay[]): PlanTemplate {
  return { ...template(), days: days as unknown[], exercise_count: 1 };
}

type QueryStub<T> = {
  data: T;
  isLoading: false;
  isError: false;
  isRefetching: false;
  refetch: jest.Mock;
};

function queryStub<T>(data: T): QueryStub<T> {
  return { data, isLoading: false, isError: false, isRefetching: false, refetch: jest.fn() };
}

function stubBuilder(plan: PlanTemplate) {
  jest.mocked(usePlanTemplate).mockReturnValue(
    queryStub(plan) as unknown as ReturnType<typeof usePlanTemplate>,
  );
  jest
    .mocked(useClients)
    .mockReturnValue(queryStub([]) as unknown as ReturnType<typeof useClients>);
}

/** Open the single day card, then the single exercise row. */
async function openExerciseRow() {
  await fireEvent.press(await screen.findByRole("button", { name: "روز الف — باز کردن" }));
  await fireEvent.press(screen.getByRole("button", { name: "جزئیات حرکت" }));
}

const DURATION_INPUT = "برای حرکات زمان‌دار";

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  jest.clearAllMocks();
  mockParams.current = {};
  jest.mocked(api.getPlanTemplates).mockResolvedValue([]);
  jest.mocked(api.updatePlanTemplate).mockResolvedValue(template());
  jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
  jest.mocked(api.getTrainingPlanDetail).mockResolvedValue(trainingPlan());
  jest.mocked(api.updateTrainingPlan).mockResolvedValue(trainingPlan());
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

function savedBuilderPayload(): { days: SavedDay[] } {
  const calls = jest.mocked(api.updatePlanTemplate).mock.calls;
  const [, , payload] = calls[calls.length - 1] as [
    string,
    string,
    { days: SavedDay[] },
  ];
  return payload;
}

describe("card #64 · timed exercises (mobile editors)", () => {
  it("a legacy row opens in reps mode and saves an explicit null", async () => {
    stubBuilder(template());
    mockParams.current = { id: "tpl-1" };

    await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await openExerciseRow();

    // Legacy shape: reps mode with per-set fields hydrated from the uniform range.
    expect(screen.getByLabelText("تکرار ست ۱").props.value).toBe("10");
    expect(screen.getByLabelText("تکرار ست ۳").props.value).toBe("10");
    expect(screen.getByText(/۱۰-۱۲ تکرار/)).toBeTruthy();

    // Edit an unrelated field so the debounced auto-save fires (there is no
    // Save button any more); the untouched row still goes out as reps.
    await fireEvent.changeText(screen.getByDisplayValue("90"), "100");
    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalled(), { timeout: 2500 });

    expect(savedBuilderPayload().days[0]?.exercises[0]?.target_duration_seconds).toBeNull();
    expect(savedBuilderPayload().days[0]?.exercises[0]?.target_reps).toBe("10-12");
  });

  it("set 45 → save → reopen renders «۴۵ ثانیه» and the same value", async () => {
    stubBuilder(template());
    mockParams.current = { id: "tpl-1" };

    const view = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await openExerciseRow();

    await fireEvent.press(screen.getByRole("button", { name: "زمانی" }));
    await fireEvent.changeText(screen.getByLabelText("زمان ست ۱"), "45");
    // The row summary flips from reps to per-set seconds as the coach edits.
    expect(screen.getAllByText(/۴۵/).length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText(/۱۰-۱۲ تکرار/)).toBeNull();

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalled(), { timeout: 2500 });

    const payload = savedBuilderPayload();
    expect(payload.days[0]?.exercises[0]?.target_duration_list?.[0]).toBe(45);
    expect(payload.days[0]?.exercises[0]?.target_duration_seconds).toBe(45);

    // Reopen exactly what the save sent — the list screen refetches from the API.
    await view.unmount();
    stubBuilder(templateFrom(echoDays(payload.days)));
    await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await openExerciseRow();

    expect(screen.getAllByText(/۴۵/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText("زمان ست ۱").props.value).toBe("45");
  });

  it("clearing the duration returns the row to reps mode and leaves rest/tempo alone", async () => {
    stubBuilder(template([storedRow({ target_duration_seconds: 45 })]));
    mockParams.current = { id: "tpl-1" };

    await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await openExerciseRow();

    const duration = screen.getByLabelText("زمان ست ۱");
    expect(duration.props.value).toBe("45");
    expect(screen.getAllByText(/۴۵/).length).toBeGreaterThanOrEqual(1);

    // Unrelated fields edited in the same session must survive the toggle.
    await fireEvent.changeText(screen.getByDisplayValue("90"), "120");
    await fireEvent.changeText(screen.getByPlaceholderText("مثلاً ۳-۱-۲"), "3-1-2");

    await fireEvent.press(screen.getByRole("button", { name: "تکرار" }));

    expect(screen.getByText(/۱۰-۱۲ تکرار/)).toBeTruthy();
    expect(screen.getByLabelText("تکرار ست ۱")).toBeTruthy();

    // Wait for the save that carries the cleared duration — an earlier debounced
    // save (rest/tempo edits) can already satisfy a bare "was called" check.
    await waitFor(
      () => {
        const exercise = savedBuilderPayload().days[0]?.exercises[0];
        expect(exercise?.target_duration_seconds).toBeNull();
        expect(exercise?.rest_interval_seconds).toBe(120);
        expect(exercise?.tempo).toBe("3-1-2");
      },
      { timeout: 2500 },
    );
  });

  it("the trainee-plan editor round-trips the duration too", async () => {
    jest
      .mocked(api.getTrainingPlanDetail)
      .mockResolvedValue(trainingPlan([storedRow({ target_duration_seconds: 60 })]));
    mockParams.current = { id: "plan-1" };

    await renderScreen(<TrainingPlanEditorScreen />);
    await screen.findByText("برنامه قدرتی");
    await openExerciseRow();

    expect(screen.getAllByText(/۶۰/).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByLabelText("زمان ست ۱").props.value).toBe("60");

    // Toggle to reps, save, and the PATCH carries an explicit null duration.
    await fireEvent.press(screen.getByRole("button", { name: "تکرار" }));
    expect(screen.getByText(/۱۰-۱۲ تکرار/)).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "ذخیره برنامه" }));
    await waitFor(() => expect(api.updateTrainingPlan).toHaveBeenCalledTimes(1));

    const [, , payload] = jest.mocked(api.updateTrainingPlan).mock.calls[0] as [
      string,
      string,
      { days: SavedDay[]; revision_number: number },
    ];
    expect(payload.days[0]?.exercises[0]?.target_duration_seconds).toBeNull();
    // The optimistic-lock token is still part of the save.
    expect(payload.revision_number).toBe(3);
  });

  it("a legacy trainee-plan row opens on reps and saves clean", async () => {
    mockParams.current = { id: "plan-1" };

    await renderScreen(<TrainingPlanEditorScreen />);
    await screen.findByText("برنامه قدرتی");
    await openExerciseRow();

    expect(screen.getByLabelText("تکرار ست ۱").props.value).toBe("10");
    expect(screen.getByText(/۱۰-۱۲ تکرار/)).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "ذخیره برنامه" }));
    await waitFor(() => expect(api.updateTrainingPlan).toHaveBeenCalledTimes(1));

    const [, , payload] = jest.mocked(api.updateTrainingPlan).mock.calls[0] as [
      string,
      string,
      { days: SavedDay[] },
    ];
    expect(payload.days[0]?.exercises[0]?.target_duration_seconds).toBeNull();
    expect(payload.days[0]?.exercises[0]?.target_reps).toBe("10-12");
  });
});
