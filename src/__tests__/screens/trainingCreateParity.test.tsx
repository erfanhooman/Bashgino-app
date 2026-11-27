/**
 * Mobile half of card #59 — the create/assignment parity contract.
 *
 * The web moved creation to a meta-only popup and moved trainee selection into
 * the editor's Students flow (#59). The phone already worked that way, so these
 * specs are attestations rather than fixes:
 *
 *   T1  create posts exactly {name, goal, description, days: []} and opens the
 *       builder with `?new=1` — no trainee is part of the document.
 *   T3  assignment is hydrated only from the server's saved assignments and the
 *       picker lists the active trainee roster (archived rows and a stale
 *       `client_id` query param cannot pre-select anyone).
 *   T4  neither the create sheet nor the editor's meta sheet carries a
 *       per-trainee helper (the web's `nameHint` copy).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TrainingLibraryScreen from "@/app/(app)/training/index";
import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import type { ClientProfile, PlanTemplate } from "@bashgino/types";

const mockParams: { current: Record<string, string> } = { current: {} };

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams.current,
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/useRequireRole", () => ({ useRequireRole: jest.fn() }));

// The utility header is chrome: it pulls session state and the unread badge,
// neither of which the create/assignment contract depends on.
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

function client(id: string, name: string, status: ClientProfile["status"]): ClientProfile {
  return {
    id,
    organization: "org-1",
    status,
    notes: null,
    user: { full_name: name } as ClientProfile["user"],
    primary_coach: null,
    workout_status: "idle",
    last_workout_completed_at: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
}

/** One-day plan whose single exercise is what makes "Save & assign" legal. */
function assignablePlan(): PlanTemplate {
  return plan({
    day_count: 1,
    exercise_count: 1,
    assignments: [{ client_profile: "c1", client_name: "سارا محمدی", is_active: true }],
    days: [
      {
        id: "day-1",
        day_number: 1,
        name: "روز اول",
        order_index: 0,
        exercises: [
          {
            id: "row-1",
            exercise: "ex-1",
            exercise_name: "پرس سینه",
            order_index: 0,
            target_sets: 3,
            target_reps: "10-12",
            rest_interval_seconds: 90,
          },
        ],
      },
    ],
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

// One client per test: mutations keep a GC timer alive after unmount, so the
// suite must tear the cache down explicitly or Jest never exits.
let queryClient: QueryClient;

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

describe("card #59 · training create parity", () => {
  it("T1 — create posts a meta-only template and opens the builder with ?new=1", async () => {
    jest.mocked(api.createPlanTemplate).mockResolvedValue(plan({ id: "tpl-new" }));

    const screen = await renderScreen(<TrainingLibraryScreen />);
    await screen.findByText("هنوز برنامه‌ای نساخته‌اید");

    await fireEvent.press(screen.getByRole("button", { name: "برنامه جدید" }));
    await fireEvent.changeText(
      await screen.findByPlaceholderText("مثلاً برنامه قدرتی ۴ روزه"),
      "برنامه قدرتی ۴ روزه",
    );
    await fireEvent.press(screen.getByRole("button", { name: "افزایش قدرت" }));
    await fireEvent.changeText(
      screen.getByPlaceholderText("برای چه ورزشکاری مناسب است؟"),
      "دوره ۸ هفته‌ای",
    );
    await fireEvent.press(screen.getByRole("button", { name: "ساخت و ادامه" }));

    await waitFor(() => expect(api.createPlanTemplate).toHaveBeenCalledTimes(1));

    const [, payload] = jest.mocked(api.createPlanTemplate).mock.calls[0] as [
      string,
      Record<string, unknown>,
    ];
    expect(payload).toEqual({
      name: "برنامه قدرتی ۴ روزه",
      goal: "STRENGTH",
      description: "دوره ۸ هفته‌ای",
      days: [],
    });
    // Nothing trainee-shaped may ride along: no client_profile, no assignees.
    expect(Object.keys(payload).sort()).toEqual(["days", "description", "goal", "name"]);

    await waitFor(() =>
      expect(router.push).toHaveBeenCalledWith("/training/builder/tpl-new?new=1"),
    );
    // The create step never assigns and never loads a roster.
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
    expect(useClients).not.toHaveBeenCalled();
  });

  it("T4 — the create sheet has no trainee selector or per-trainee helper", async () => {
    const screen = await renderScreen(<TrainingLibraryScreen />);
    await screen.findByText("هنوز برنامه‌ای نساخته‌اید");
    await fireEvent.press(screen.getByRole("button", { name: "برنامه جدید" }));

    // The sheet is title + goal + description only.
    expect(await screen.findByText("عنوان برنامه")).toBeTruthy();
    expect(screen.getByText("هدف تمرینی")).toBeTruthy();
    expect(screen.getByText("توضیح")).toBeTruthy();
    expect(screen.queryByText(/انتخاب ورزشکار|تخصیص به ورزشکاران|شاگردان/)).toBeNull();
    expect(screen.queryByText(/فقط برای همین شاگرد|نسخه‌های شاگردان دیگر/)).toBeNull();
    expect(useClients).not.toHaveBeenCalled();
  });

  it("T3 — assignees hydrate from the server and the picker lists active trainees only", async () => {
    const clients = [
      client("c1", "سارا محمدی", "ACTIVE"),
      client("c2", "مینا رضایی", "ONBOARDING_PENDING"),
      client("c3", "آرش قدیمی", "ARCHIVED"),
    ];
    jest.mocked(usePlanTemplate).mockReturnValue(
      queryStub(assignablePlan()) as unknown as ReturnType<typeof usePlanTemplate>,
    );
    jest.mocked(useClients).mockReturnValue(
      queryStub(clients) as unknown as ReturnType<typeof useClients>,
    );
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);

    // A stale deep link must not pre-select anyone: the server's assignment (c1)
    // is the only seed, and `client_id` is not a parameter the screen reads.
    mockParams.current = { id: "tpl-1", client_id: "c2" };
    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "تخصیص به ورزشکاران" }));
    expect(await screen.findByText("تخصیص برنامه")).toBeTruthy();
    expect(screen.getByText("سارا محمدی")).toBeTruthy();
    expect(screen.getByText("مینا رضایی")).toBeTruthy();
    // Archived trainees never appear in the assignee picker.
    expect(screen.queryByText("آرش قدیمی")).toBeNull();

    // Picking مینا adds her; سارا was already assigned by the server.
    await fireEvent.press(screen.getByText("مینا رضایی"));
    await fireEvent.press(screen.getByRole("button", { name: "ثبت تخصیص" }));
    await fireEvent.press(await screen.findByRole("button", { name: "ذخیره و تخصیص" }));

    await waitFor(() =>
      expect(api.setPlanTemplateAssignments).toHaveBeenCalledWith("org-1", "tpl-1", {
        client_profile_ids: ["c1", "c2"],
        sync_content: true,
      }),
    );
    // The tap *added* c2: had the stale `client_id` pre-selected her, the same
    // tap would have removed her and the payload would be ["c1"].
  });

  it("T4 — the editor meta sheet has no per-trainee title helper", async () => {
    const clients = [client("c1", "سارا محمدی", "ACTIVE")];
    jest.mocked(usePlanTemplate).mockReturnValue(
      queryStub(plan()) as unknown as ReturnType<typeof usePlanTemplate>,
    );
    jest.mocked(useClients).mockReturnValue(
      queryStub(clients) as unknown as ReturnType<typeof useClients>,
    );

    mockParams.current = { id: "tpl-1" };
    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));

    expect(await screen.findByText("اطلاعات برنامه")).toBeTruthy();
    expect(screen.getByDisplayValue("برنامه قدرتی")).toBeTruthy();
    expect(
      screen.queryByText(/فقط برای همین شاگرد|نسخه‌های شاگردان دیگر|برای همین ورزشکار/),
    ).toBeNull();
    // The meta sheet edits the reusable template, so it must not list trainees.
    expect(screen.queryByText("سارا محمدی")).toBeNull();
  });
});
