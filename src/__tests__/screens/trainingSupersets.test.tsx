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
        scheduled_date: null,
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

describe("card #42 · builder supersets", () => {
  it("links a row to the one above, then extends the same group with the next row", async () => {
    const screen = await openBuilder(plan());

    // Three solo rows: the first cannot link to a previous row.
    const links = screen.getAllByRole("button", { name: "اتصال به حرکت قبلی" });
    expect(links).toHaveLength(3);
    expect(links[0]).toBeDisabled();

    await fireEvent.press(links[1]!);

    expect(await screen.findByText("سوپرست ۱ · A")).toBeTruthy();
    expect(screen.getByText("سوپرست ۱ · B")).toBeTruthy();
    // One dissolve affordance on the group's first leg.
    expect(screen.getAllByRole("button", { name: "حذف سوپرست" })).toHaveLength(1);

    // Only the third row is still free; linking it joins the existing group.
    const remaining = screen.getAllByRole("button", { name: "اتصال به حرکت قبلی" });
    expect(remaining).toHaveLength(1);
    await fireEvent.press(remaining[0]!);

    expect(await screen.findByText("سوپرست ۱ · C")).toBeTruthy();
    expect(screen.queryByText(/سوپرست ۲/)).toBeNull();
    expect(screen.getAllByRole("button", { name: "حذف سوپرست" })).toHaveLength(1);
  });

  it("ungroups one leg and hides the chrome once a group is down to a single row", async () => {
    const stored = plan([
      { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1, group: "ss-stored" },
      { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2, group: "ss-stored" },
      { id: "row-3", exerciseId: "ex-3", name: "ددلیفت", order: 3, group: "ss-stored" },
    ]);
    const screen = await openBuilder(stored);

    // Hydration alone is enough: the stored group survives the editor.
    expect(await screen.findByText("سوپرست ۱ · A")).toBeTruthy();
    expect(screen.getByText("سوپرست ۱ · B")).toBeTruthy();
    expect(screen.getByText("سوپرست ۱ · C")).toBeTruthy();

    const ungroup = screen.getAllByRole("button", { name: "جدا کردن از سوپرست" });
    await fireEvent.press(ungroup[2]!);

    // Two legs remain: the group is still real, the third row is solo.
    await waitFor(() => expect(screen.queryByText("سوپرست ۱ · C")).toBeNull());
    expect(screen.getByText("سوپرست ۱ · A")).toBeTruthy();
    expect(screen.getByText("سوپرست ۱ · B")).toBeTruthy();

    const remaining = screen.getAllByRole("button", { name: "جدا کردن از سوپرست" });
    await fireEvent.press(remaining[1]!);

    // Singleton rule: the last leg is solo — no badge, no dissolve control.
    await waitFor(() => expect(screen.queryByText(/سوپرست/)).toBeNull());
    expect(screen.queryByRole("button", { name: "حذف سوپرست" })).toBeNull();
  });

  it("dissolves a group in one tap", async () => {
    const stored = plan([
      { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1, group: "ss-stored" },
      { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2, group: "ss-stored" },
      { id: "row-3", exerciseId: "ex-3", name: "ددلیفت", order: 3 },
    ]);
    const screen = await openBuilder(stored);

    await fireEvent.press(screen.getByRole("button", { name: "حذف سوپرست" }));

    await waitFor(() => expect(screen.queryByText(/سوپرست/)).toBeNull());
    expect(screen.getAllByRole("button", { name: "اتصال به حرکت قبلی" })).toHaveLength(3);
  });

  it("regroups a leg into the previous row's group", async () => {
    const four = plan([
      { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1, group: "ss-a" },
      { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2, group: "ss-a" },
      { id: "row-3", exerciseId: "ex-3", name: "ددلیفت", order: 3, group: "ss-b" },
      { id: "row-4", exerciseId: "ex-4", name: "بارفیکس", order: 4, group: "ss-b" },
    ]);
    const screen = await openBuilder(four);

    expect(screen.getByText("سوپرست ۱ · A")).toBeTruthy();
    expect(screen.getByText("سوپرست ۲ · A")).toBeTruthy();

    // Row 3 leaves group 2, then links upward into group 1.
    const ungroup = screen.getAllByRole("button", { name: "جدا کردن از سوپرست" });
    await fireEvent.press(ungroup[2]!);

    const links = screen.getAllByRole("button", { name: "اتصال به حرکت قبلی" });
    // Row 3 is free and row 4's group is a singleton (so its link control is
    // also free); rows 1–2 are already grouped.
    expect(links).toHaveLength(2);
    await fireEvent.press(links[0]!);

    expect(await screen.findByText("سوپرست ۱ · C")).toBeTruthy();
    // Group 2 was left with one leg, so its chrome disappears.
    expect(screen.queryByText(/سوپرست ۲/)).toBeNull();
  });

  it("saves a stored group so the web reader keeps it", async () => {
    const stored = plan([
      { id: "row-1", exerciseId: "ex-1", name: "پرس سینه", order: 1, group: "ss-stored" },
      { id: "row-2", exerciseId: "ex-2", name: "اسکوات", order: 2, group: "ss-stored" },
      { id: "row-3", exerciseId: "ex-3", name: "ددلیفت", order: 3 },
    ]);
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(stored);
    const screen = await openBuilder(stored);

    // Touch the metadata so the debounced auto-save fires (no Save button).
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "برنامه قدرتی — بازبینی");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2500 });
    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      {
        days: { exercises: Record<string, unknown>[] }[];
      },
    ];

    expect(payload.days[0]?.exercises.map((exercise) => exercise.superset_group)).toEqual([
      "ss-stored",
      "ss-stored",
      null,
    ]);
    // The web hydrator reads the snake_case key, never a camelCase copy.
    expect(payload.days[0]?.exercises[0]).not.toHaveProperty("supersetGroup");
  });

  it("saves a freshly linked group under one shared id", async () => {
    const stored = plan();
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(stored);
    const screen = await openBuilder(stored);

    const links = screen.getAllByRole("button", { name: "اتصال به حرکت قبلی" });
    await fireEvent.press(links[1]!);

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2500 });

    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      { days: { exercises: Record<string, unknown>[] }[] },
    ];
    const groups = payload.days[0]?.exercises.map((exercise) => exercise.superset_group);

    expect(typeof groups?.[0]).toBe("string");
    expect(groups?.[0]).toBe(groups?.[1]);
    expect(String(groups?.[0])).toMatch(/^ss-/);
    expect(String(groups?.[0]).length).toBeLessThanOrEqual(36);
    expect(groups?.[2]).toBeNull();
  });
});
