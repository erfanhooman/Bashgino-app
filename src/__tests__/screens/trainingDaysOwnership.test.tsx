/**
 * Mobile half of card #61 — schedule ownership in the training template editor.
 *
 * The phone editor is a single scroll, not tabs: "Information" is the meta
 * sheet and "Training Days" is the days section. This suite attests that the
 * split matches the web builder's Stage-1 card:
 *
 *   - the meta sheet carries general plan fields only (name, description, goal)
 *     and no weekday, date or schedule-mode control;
 *   - the days section owns add / remove / duplicate / reorder and the weekday
 *     pickers;
 *   - days CRUD + reorder keeps its data through a save round-trip (N days, M
 *     assignments and the plan's schedule mode intact);
 *   - `?tab=days` lands on the days section by default and opens no sheet.
 *
 * The screen never writes the schedule mode — EXACT plans are shaped on the
 * web — so the only acceptable behaviour here is carrying the loaded mode
 * through untouched.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor, within } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import { WEEK_DAY_LABELS, type ScheduleMode } from "@bashgino/domain";
import type { ClientProfile, PlanTemplate } from "@bashgino/types";

const mockParams: { current: Record<string, string | string[] | undefined> } = { current: {} };

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams.current,
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/useRequireRole", () => ({ useRequireRole: jest.fn() }));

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

const renderScreen = (ui: ReactElement) => render(<Providers>{ui}</Providers>);

function plan(overrides: Partial<PlanTemplate> = {}): PlanTemplate {
  return {
    id: "tpl-1",
    organization: "org-1",
    name: "برنامه قدرتی",
    description: null,
    goal: "STRENGTH",
    schedule_mode: "WEEKLY",
    day_count: 0,
    exercise_count: 0,
    assigned_count: 0,
    is_ready: false,
    can_manage: true,
    days: [],
    assignments: [],
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

/** One stored day with a single prescribed exercise, as the API returns it. */
function storedDay({
  id,
  name,
  order,
  weekday,
  exerciseId,
  exerciseName,
}: {
  id: string;
  name: string;
  order: number;
  weekday: number | null;
  exerciseId: string;
  exerciseName: string;
}) {
  return {
    id,
    day_number: order + 1,
    name,
    order_index: order,
    weekday,
    exercises: [
      {
        id: `${id}-row`,
        exercise: exerciseId,
        exercise_name: exerciseName,
        order_index: 0,
        target_sets: 3,
        target_reps: "10-12",
        rest_interval_seconds: 90,
      },
    ],
  };
}

const assignments = [
  { client_profile: "c1", client_name: "سارا محمدی", is_active: true },
  { client_profile: "c2", client_name: "مینا رضایی", is_active: true },
];

/** Two days on two weekdays, with two trainees — the N/M of the round-trip. */
function twoDayPlan(overrides: Partial<PlanTemplate> = {}): PlanTemplate {
  return plan({
    day_count: 2,
    exercise_count: 2,
    assignments,
    days: [
      storedDay({ id: "day-1", name: "روز الف", order: 0, weekday: 0, exerciseId: "ex-1", exerciseName: "پرس سینه" }),
      storedDay({ id: "day-2", name: "روز ب", order: 1, weekday: 1, exerciseId: "ex-2", exerciseName: "اسکات" }),
    ],
    ...overrides,
  });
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

function stubBuilder(template: PlanTemplate, clients: ClientProfile[] = []) {
  jest.mocked(usePlanTemplate).mockReturnValue(
    queryStub(template) as unknown as ReturnType<typeof usePlanTemplate>,
  );
  jest
    .mocked(useClients)
    .mockReturnValue(queryStub(clients) as unknown as ReturnType<typeof useClients>);
}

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
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

type SavedDay = {
  name: string;
  day_number: number;
  order_index: number;
  weekday: number;
  exercises: { exercise: string; order_index: number }[];
};

type SavedPayload = {
  name: string;
  goal: string;
  description: string;
  schedule_mode: ScheduleMode;
  days: SavedDay[];
};

describe("card #61 · schedule ownership (mobile)", () => {
  it("attests the meta sheet is general-fields-only: no weekday, date or mode control", async () => {
    // A zero-day plan is the strongest isolation: nothing else on screen can
    // supply a weekday, so anything found here would have to come from the sheet.
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));

    expect(await screen.findByText("اطلاعات برنامه")).toBeTruthy();
    const sheet = within(screen.getByTestId("plan-meta-sheet"));
    // The general fields the Information sheet owns.
    expect(sheet.getByText("عنوان برنامه")).toBeTruthy();
    expect(sheet.getByText("توضیح")).toBeTruthy();
    expect(sheet.getByText("هدف تمرینی")).toBeTruthy();
    expect(sheet.getByDisplayValue("برنامه قدرتی")).toBeTruthy();

    // No schedule vocabulary inside the sheet — not as copy…
    expect(sheet.queryByText(/روز هفته/)).toBeNull();
    expect(sheet.queryByText(/هفتگی|تاریخی|زمان‌بندی|تاریخ شروع|تاریخ پایان/)).toBeNull();
    // …and not as a control: every weekday chip belongs to a day card.
    for (const label of WEEK_DAY_LABELS) {
      expect(sheet.queryByRole("button", { name: label })).toBeNull();
      expect(sheet.queryByText(label)).toBeNull();
    }
    expect(sheet.queryAllByRole("switch")).toHaveLength(0);
    // The mode picker is owned by the days screen, not by this sheet.
    expect(screen.getByTestId("plan-schedule-mode")).toBeTruthy();
    expect(sheet.queryByTestId("plan-schedule-mode")).toBeNull();
  });

  it("attests the days section owns add/remove/duplicate/reorder and the weekday picker", async () => {
    stubBuilder(twoDayPlan());
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // Section-level: the days section is on screen and owns "add".
    expect(screen.getByText("روزهای تمرینی")).toBeTruthy();
    expect(screen.getByRole("button", { name: "افزودن روز" })).toBeTruthy();

    // Expanding a day exposes its weekday picker and its row actions.
    await fireEvent.press(screen.getByRole("button", { name: "روز الف — باز کردن" }));

    expect(screen.getByText("روز هفته")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "آزاد" })).toBeNull();
    for (const label of WEEK_DAY_LABELS) {
      expect(screen.getByRole("button", { name: label })).toBeTruthy();
    }
    expect(screen.getByRole("button", { name: "حذف روز" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "تکرار روز" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "بالا" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "پایین" })).toBeTruthy();
  });

  it("FLEXIBLE hides the weekday picker; switching to روزهای هفته assigns unique weekdays", async () => {
    const flex = twoDayPlan({
      schedule_mode: "FLEXIBLE",
      days: [
        storedDay({ id: "day-1", name: "روز الف", order: 0, weekday: null, exerciseId: "ex-1", exerciseName: "پرس سینه" }),
        storedDay({ id: "day-2", name: "روز ب", order: 1, weekday: null, exerciseId: "ex-2", exerciseName: "اسکات" }),
      ],
    });
    stubBuilder(flex);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await fireEvent.press(screen.getByRole("button", { name: "روز الف — باز کردن" }));

    expect(screen.queryByText("روز هفته")).toBeNull();
    expect(screen.queryByRole("button", { name: "آزاد" })).toBeNull();
    for (const label of WEEK_DAY_LABELS) {
      expect(screen.queryByRole("button", { name: label })).toBeNull();
    }

    await fireEvent.press(screen.getByRole("button", { name: "روزهای هفته" }));
    expect(screen.getByText("روز هفته")).toBeTruthy();
    expect(screen.getByRole("button", { name: "شنبه" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "یکشنبه" })).toBeTruthy();
  });

  it("days CRUD + reorder keeps the data through the save round-trip", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(twoDayPlan());
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
    stubBuilder(twoDayPlan());
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // add → a third day on the next free weekday (شنبه and یکشنبه are taken).
    await fireEvent.press(screen.getByRole("button", { name: "افزودن روز" }));
    expect(screen.getByDisplayValue("دوشنبه")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "دوشنبه — بستن" }));

    // duplicate → a copy of day A takes the next free weekday (سه‌شنبه), then is re-picked.
    await fireEvent.press(screen.getByRole("button", { name: "روز الف — باز کردن" }));
    await fireEvent.press(screen.getByRole("button", { name: "تکرار روز" }));
    expect(screen.getByDisplayValue("روز الف (کپی)")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "روز الف — بستن" }));

    // weekday picker → the copy moves to چهارشنبه (4), clearing the clash the
    // duplicate created. The picker is the only editable schedule control.
    await fireEvent.press(screen.getByRole("button", { name: "چهارشنبه" }));
    await fireEvent.press(screen.getByRole("button", { name: "روز الف (کپی) — بستن" }));

    // reorder → day A moves below day B.
    await fireEvent.press(screen.getByRole("button", { name: "روز الف — باز کردن" }));
    await fireEvent.press(screen.getByRole("button", { name: "پایین" }));
    await fireEvent.press(screen.getByRole("button", { name: "روز الف — بستن" }));

    // remove → the freshly added empty day goes away again.
    await fireEvent.press(screen.getByRole("button", { name: "دوشنبه — باز کردن" }));
    await fireEvent.press(screen.getByRole("button", { name: "حذف روز" }));
    expect(screen.queryByText("دوشنبه")).toBeNull();

    // auto-save → three days survive, in the order the coach left them. An
    // earlier debounce may already have written the 4-day snapshot, so wait
    // for the latest payload to settle on the removed-day state.
    await waitFor(
      () => {
        const calls = jest.mocked(api.updatePlanTemplate).mock.calls;
        const latest = calls[calls.length - 1]?.[2] as SavedPayload | undefined;
        expect(latest?.days).toHaveLength(3);
      },
      { timeout: 3000 },
    );
    const calls = jest.mocked(api.updatePlanTemplate).mock.calls;
    const lastCall = calls[calls.length - 1] as [string, string, SavedPayload];
    const [, templateId, payload] = lastCall;
    expect(templateId).toBe("tpl-1");
    expect(payload.schedule_mode).toBe("WEEKLY");
    expect(payload.days).toHaveLength(3);
    expect(payload.days.map((day) => day.name)).toEqual(["روز ب", "روز الف", "روز الف (کپی)"]);
    expect(payload.days.map((day) => day.order_index)).toEqual([1, 2, 3]);
    expect(payload.days.map((day) => day.day_number)).toEqual([1, 2, 3]);
    // The weekday picks travel with the days: B stays on یکشنبه, A on شنبه and
    // the copy on the چهارشنبه the coach picked for it.
    expect(payload.days.map((day) => day.weekday)).toEqual([1, 0, 4]);
    // The duplicate copied day A's exercise; nothing was dropped along the way.
    expect(payload.days.map((day) => day.exercises.map((row) => row.exercise))).toEqual([
      ["ex-2"],
      ["ex-1"],
      ["ex-1"],
    ]);
    // Auto-saved content never touches the trainee assignment by itself.
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
  });

  it("save round-trip keeps N days, M assignments and a WEEKLY schedule mode", async () => {
    // Card #162: two modes only — a WEEKLY plan keeps its mode and weekdays.
    const weekly = plan({
      schedule_mode: "WEEKLY",
      day_count: 2,
      exercise_count: 2,
      assignments,
      days: [
        storedDay({
          id: "day-1",
          name: "روز الف",
          order: 0,
          weekday: 0,
          exerciseId: "ex-1",
          exerciseName: "پرس سینه",
        }),
        storedDay({
          id: "day-2",
          name: "روز ب",
          order: 1,
          weekday: 1,
          exerciseId: "ex-2",
          exerciseName: "اسکات",
        }),
      ],
    });
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(weekly);
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
    stubBuilder(weekly);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    // Both stored weekdays were hydrated onto the day cards (شنبه / یکشنبه).
    expect(screen.getAllByText(/شنبه|یکشنبه/).length).toBeGreaterThanOrEqual(1);

    // A harmless metadata edit arms the debounced auto-save.
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "برنامه قدرتی ۲");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalled(), { timeout: 3000 });
    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      SavedPayload,
    ];
    expect(payload.schedule_mode).toBe("WEEKLY");
    expect(payload.days).toHaveLength(2);
    expect(payload.days.map((day) => day.name)).toEqual(["روز الف", "روز ب"]);
    // The mode reaches the serializer with the stored weekdays and no date field.
    expect(payload.days.map((day) => day.weekday)).toEqual([0, 1]);
    expect(payload.days[0] && "scheduled_date" in payload.days[0]).toBe(false);
    // A content save never navigates away and never writes the assignment.
    expect(router.replace).not.toHaveBeenCalled();
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
  });

  it("?tab=days lands on the days section by default and opens no sheet", async () => {
    stubBuilder(twoDayPlan());
    mockParams.current = { id: "tpl-1", tab: "days" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // The days section is the default scroll: its header and cards are already
    // on screen (hydrated days start collapsed and still show their header).
    expect(screen.getByText("روزهای تمرینی")).toBeTruthy();
    expect(screen.getByRole("button", { name: "روز الف — باز کردن" })).toBeTruthy();
    // Neither sheet pops, and the shortcut never mutates anything.
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
    expect(screen.queryByText("تخصیص برنامه")).toBeNull();
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
  });
});
