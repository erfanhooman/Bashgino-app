/**
 * Mobile half of card #42 — supersets in the coach's builder.
 *
 * The stored document is opaque: rows share a `superset_group` id across the
 * API and both clients. These specs pin the phone's side of that contract:
 *
 *   - linking a row to the one above starts a group; linking the next row
 *     extends it instead of creating a second group;
 *   - ungrouping one leg keeps the rest of the group, and a group that shrinks
 *     to a single row loses all chrome ("no superset of one");
 *   - dissolve detaches every leg at once;
 *   - a group that arrived from the server renders as a group without any
 *     interaction (the old hardcoded `null` silently stripped it on save);
 *   - save writes `superset_group` — the exact key the web hydrator reads.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import type { PlanTemplate } from "@bashgino/types";

const mockParams: { current: Record<string, string | string[] | undefined> } = { current: {} };

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn() },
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

type ExerciseSeed = {
  id: string;
  exerciseId: string;
  name: string;
  order: number;
  group?: string | null;
};

function row(seed: ExerciseSeed) {
  return {
    id: seed.id,
    exercise: seed.exerciseId,
    exercise_name: seed.name,
    order_index: seed.order,
    target_sets: 3,
    target_reps: "10",
    rest_interval_seconds: 90,
    superset_group: seed.group ?? null,
  };
}

/** Three-row day by default; the third row is needed for the link/extend path. */
function plan(seeds: ExerciseSeed[] = []): PlanTemplate {
  const exercises =
    seeds.length > 0
      ? seeds
      : [
          { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1 },
          { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2 },
          { id: "row-3", exerciseId: "ex-3", name: "ددلیفت", order: 3 },
        ];

  return {
    id: "tpl-1",
    organization: "org-1",
    name: "برنامه قدرتی",
    description: null,
    goal: "STRENGTH",
    schedule_mode: "WEEKLY",
    day_count: 1,
    exercise_count: exercises.length,
    assigned_count: 0,
    is_ready: true,
    can_manage: true,
    days: [
      {
        id: "day-1",
        day_number: 1,
        name: "روز اول",
        order_index: 0,
        weekday: 0,
        exercises: exercises.map(row),
      },
    ],
    assignments: [],
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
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

function stubBuilder(template: PlanTemplate) {
  jest.mocked(usePlanTemplate).mockReturnValue(
    queryStub(template) as unknown as ReturnType<typeof usePlanTemplate>,
  );
  jest
    .mocked(useClients)
    .mockReturnValue(queryStub([]) as unknown as ReturnType<typeof useClients>);
}

async function openBuilder(template: PlanTemplate) {
  stubBuilder(template);
  const screen = await renderScreen(<TrainingBuilderScreen />);
  await screen.findByText("برنامه قدرتی");
  // Hydrated days start collapsed; the group controls live in the body.
  await fireEvent.press(screen.getByRole("button", { name: "روز اول — باز کردن" }));
  return screen;
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  jest.clearAllMocks();
  mockParams.current = { id: "tpl-1" };
  jest.mocked(api.getPlanTemplates).mockResolvedValue([]);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

describe("card #168 · builder supersets (multi-select)", () => {
  it("groups selected rows into one contiguous superset and autosaves", async () => {
    const stored = plan();
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(stored);
    const screen = await openBuilder(stored);

    await fireEvent.press(screen.getByRole("button", { name: "تنظیم سوپرست" }));
    const boxes = screen.getAllByRole("checkbox");
    expect(boxes).toHaveLength(3);
    await fireEvent.press(screen.getByLabelText("انتخاب پرس سینه برای سوپرست"));
    await fireEvent.press(screen.getByLabelText("انتخاب اسکوات برای سوپرست"));
    await fireEvent.press(screen.getByRole("button", { name: "اتصال (۲)" }));

    expect(await screen.findByText("سوپرست ۱ · A")).toBeTruthy();
    expect(screen.getByText("سوپرست ۱ · B")).toBeTruthy();
    expect(screen.queryByText(/سوپرست ۱ · C/)).toBeNull();
    // First member's dissolve header + toolbar hide-all both exist.
    expect(screen.getAllByRole("button", { name: "حذف سوپرست" }).length).toBeGreaterThanOrEqual(1);

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2500 });
    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      { days: { exercises: Record<string, unknown>[] }[] },
    ];
    const groups = payload.days[0]?.exercises.map((exercise) => exercise.superset_group);
    expect(typeof groups?.[0]).toBe("string");
    expect(groups?.[0]).toBe(groups?.[1]);
    expect(groups?.[2]).toBeNull();
    expect(payload.days[0]?.exercises[0]).not.toHaveProperty("supersetGroup");
  });

  it("hydrates a stored group with A/B badges and clears all with «حذف سوپرست»", async () => {
    const stored = plan([
      { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1, group: "ss-stored" },
      { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2, group: "ss-stored" },
      { id: "row-3", exerciseId: "ex-3", name: "ددلیفت", order: 3 },
    ]);
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(stored);
    const screen = await openBuilder(stored);
    expect(await screen.findByText("سوپرست ۱ · A")).toBeTruthy();
    expect(screen.getByText("سوپرست ۱ · B")).toBeTruthy();

    const clears = screen.getAllByRole("button", { name: "حذف سوپرست" });
    await fireEvent.press(clears[0]!);

    await waitFor(() => expect(screen.queryByText(/سوپرست ۱/)).toBeNull());
    expect(screen.queryByRole("checkbox")).toBeNull();
    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalled(), { timeout: 2500 });
    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      { days: { exercises: Record<string, unknown>[] }[] },
    ];
    expect(payload.days[0]?.exercises.map((exercise) => exercise.superset_group)).toEqual([
      null,
      null,
      null,
    ]);
  });

  it("ungrouping a leg clears a scattered/singleton group (contiguous invariant)", async () => {
    const stored = plan([
      { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1, group: "ss-stored" },
      { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2, group: "ss-stored" },
    ]);
    const screen = await openBuilder(stored);
    expect(await screen.findByText("سوپرست ۱ · A")).toBeTruthy();
    const ungroup = screen.getAllByRole("button", { name: "جدا کردن از سوپرست" });
    await fireEvent.press(ungroup[0]!);
    await waitFor(() => expect(screen.queryByText(/سوپرست ۱/)).toBeNull());
  });

  it("saves the stored group so the web reader keeps superset_group", async () => {
    const stored = plan([
      { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1, group: "ss-stored" },
      { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2, group: "ss-stored" },
      { id: "row-3", exerciseId: "ex-3", name: "ددلیفت", order: 3 },
    ]);
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(stored);
    const screen = await openBuilder(stored);

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(
      await screen.findByDisplayValue("برنامه قدرتی"),
      "برنامه قدرتی — بازبینی",
    );
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2500 });
    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      { days: { exercises: Record<string, unknown>[] }[] },
    ];
    expect(payload.days[0]?.exercises.map((exercise) => exercise.superset_group)).toEqual([
      "ss-stored",
      "ss-stored",
      null,
    ]);
    expect(payload.days[0]?.exercises[0]).not.toHaveProperty("supersetGroup");
  });
});
