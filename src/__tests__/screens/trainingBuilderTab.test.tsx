/**
 * Mobile half of card #60 — `?tab=` section shortcuts and the read-only gate.
 *
 * The training library links into the same builder with a one-shot query param
 * (`?tab=info|days|students`). expo-router types a search param as
 * `string | string[]`, so a duplicated key arrives as an array and must be
 * folded to its first value before any comparison. The `info` shortcut may only
 * pop the meta sheet on a plan the coach can edit; `students`/`trainees` must
 * keep opening the assignment sheet even on a read-only plan, because that
 * sheet is the only way to assign someone to a colleague's template.
 *
 * The specs cover the mobile side of M1-M6 plus the edges around the one-shot
 * ref guard, and attest that the save/assign contract (#65 boundary) is
 * untouched: any `saveAndAssign` / `didAssign` / `scheduleMode` / footer delta
 * fails here.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TrainingLibraryScreen from "@/app/(app)/training/index";
import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { claimBuilderTab, resolveBuilderTabIntent } from "@/features/training/builderTab";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { qk } from "@/services/query";
import { ThemeProvider } from "@/theme";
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

/** Stable wrapper so `rerender` keeps the providers (and their state) mounted. */
const wrap = (ui: ReactElement) => <Providers>{ui}</Providers>;
const renderScreen = (ui: ReactElement) => render(wrap(ui));

/**
 * The screen's `onRefresh` is `() => void query.refetch()`; RN's native
 * RefreshControl host exposes no callable props under this RNTL version, so the
 * specs drive the same query method the pull gesture drives.
 */
function refetch(template: { refetch: jest.Mock }) {
  template.refetch();
}

/** First match of a multi-element query (the repo typechecks with noUncheckedIndexedAccess). */
function first<T>(items: T[]): T {
  const [item] = items;
  if (item === undefined) throw new Error("expected at least one match");
  return item;
}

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
function assignablePlan(overrides: Partial<PlanTemplate> = {}): PlanTemplate {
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
    ...overrides,
  });
}

type QueryStub<T> = {
  data: T | undefined;
  isLoading: boolean;
  isError: false;
  isRefetching: boolean;
  refetch: jest.Mock;
};

function queryStub<T>(data: T): QueryStub<T> {
  return { data, isLoading: false, isError: false, isRefetching: false, refetch: jest.fn() };
}

function loadingStub(): QueryStub<PlanTemplate> {
  return { data: undefined, isLoading: true, isError: false, isRefetching: false, refetch: jest.fn() };
}

function stubBuilder(template: PlanTemplate, clients: ClientProfile[] = []) {
  const builder = queryStub(template);
  jest.mocked(usePlanTemplate).mockReturnValue(builder as unknown as ReturnType<typeof usePlanTemplate>);
  jest
    .mocked(useClients)
    .mockReturnValue(queryStub(clients) as unknown as ReturnType<typeof useClients>);
  return builder;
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

describe("card #60 · tab resolution (unit)", () => {
  it("folds an array param to its first value before comparing", () => {
    // `?tab=info&tab=days` reaches the screen as ["info", "days"].
    expect(resolveBuilderTabIntent(["info", "days"], false)).toBe("meta");
    expect(resolveBuilderTabIntent(["students", "info"], false)).toBe("assign");
    expect(resolveBuilderTabIntent(["trainees"], false)).toBe("assign");
    expect(resolveBuilderTabIntent(["days", "info"], false)).toBe("scroll");
    expect(resolveBuilderTabIntent([], false)).toBeNull();
  });

  it("maps the canonical vocabulary and the students alias", () => {
    expect(resolveBuilderTabIntent("info", false)).toBe("meta");
    expect(resolveBuilderTabIntent("days", false)).toBe("scroll");
    expect(resolveBuilderTabIntent("trainees", false)).toBe("assign");
    expect(resolveBuilderTabIntent("students", false)).toBe("assign");
  });

  it("never opens meta on a read-only or not-yet-known plan, but still assigns", () => {
    expect(resolveBuilderTabIntent("info", true)).toBe("scroll");
    expect(resolveBuilderTabIntent("info", null)).toBeNull();
    expect(resolveBuilderTabIntent("trainees", true)).toBe("assign");
    expect(resolveBuilderTabIntent("students", null)).toBe("assign");
  });

  it("defaults unknown and missing values to no intent (plain scroll)", () => {
    expect(resolveBuilderTabIntent("nope", false)).toBeNull();
    expect(resolveBuilderTabIntent("INFO", false)).toBeNull();
    expect(resolveBuilderTabIntent(undefined, false)).toBeNull();
    expect(resolveBuilderTabIntent("", false)).toBeNull();
  });

  it("claims once and never again", () => {
    const ref = { current: false };
    expect(claimBuilderTab(ref, "meta")).toBe("meta");
    expect(ref.current).toBe(true);
    expect(claimBuilderTab(ref, "assign")).toBeNull();
    expect(claimBuilderTab(ref, "meta")).toBeNull();
  });

  it("does not burn the claim on a pending intent", () => {
    const ref = { current: false };
    expect(claimBuilderTab(ref, null)).toBeNull();
    expect(ref.current).toBe(false);
    // Once the template loads, the same `info` shortcut still gets its chance.
    expect(claimBuilderTab(ref, "meta")).toBe("meta");
  });

  it("consumes recognised no-ops so a later param change cannot reopen", () => {
    const ref = { current: false };
    expect(claimBuilderTab(ref, "scroll")).toBe("scroll");
    expect(ref.current).toBe(true);
    expect(claimBuilderTab(ref, "meta")).toBeNull();
  });
});

describe("card #60 · library shortcuts (M1)", () => {
  it("pushes the matching ?tab= for the tapped card", async () => {
    jest.mocked(api.getPlanTemplates).mockResolvedValue([plan({ id: "tpl-7f3a" })]);

    const screen = await renderScreen(<TrainingLibraryScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "اطلاعات" }));
    await fireEvent.press(screen.getByRole("button", { name: "روزهای تمرین" }));
    await fireEvent.press(screen.getByRole("button", { name: "شاگردان" }));

    expect(router.push).toHaveBeenCalledWith("/training/builder/tpl-7f3a?tab=info");
    expect(router.push).toHaveBeenCalledWith("/training/builder/tpl-7f3a?tab=days");
    expect(router.push).toHaveBeenCalledWith("/training/builder/tpl-7f3a?tab=students");
  });

  it("keeps the shortcuts on a read-only card, because they are its only way to assign", async () => {
    jest.mocked(api.getPlanTemplates).mockResolvedValue([plan({ id: "tpl-other", can_manage: false })]);

    const screen = await renderScreen(<TrainingLibraryScreen />);
    await screen.findByText("برنامه‌های مربیان دیگر");

    // The destructive "حذف" is gone, the section shortcuts are not.
    expect(screen.queryByRole("button", { name: /حذف برنامه/ })).toBeNull();
    await fireEvent.press(screen.getByRole("button", { name: "شاگردان" }));
    expect(router.push).toHaveBeenCalledWith("/training/builder/tpl-other?tab=students");
  });

  it("re-lands on the same shortcuts after a pull-to-refresh", async () => {
    jest.mocked(api.getPlanTemplates).mockResolvedValue([plan({ id: "tpl-refresh" })]);

    const screen = await renderScreen(<TrainingLibraryScreen />);
    await screen.findByText("برنامه قدرتی");

    await act(async () => {
      await queryClient.refetchQueries({ queryKey: qk.planTemplates("org-1") });
    });
    expect(api.getPlanTemplates).toHaveBeenCalledTimes(2);

    await fireEvent.press(await screen.findByRole("button", { name: "اطلاعات" }));
    expect(router.push).toHaveBeenCalledWith("/training/builder/tpl-refresh?tab=info");
  });
});

describe("card #60 · builder shortcuts (M2, M6)", () => {
  it("M2 — ?tab=info opens the meta sheet", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: "info" };

    const screen = await renderScreen(<TrainingBuilderScreen />);

    expect(await screen.findByText("اطلاعات برنامه")).toBeTruthy();
    expect(screen.queryByText("تخصیص برنامه")).toBeNull();
  });

  it.each(["students", "trainees"])("M2 — ?tab=%s opens the assignment sheet", async (value) => {
    stubBuilder(plan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1", tab: value };

    const screen = await renderScreen(<TrainingBuilderScreen />);

    expect(await screen.findByText("تخصیص برنامه")).toBeTruthy();
    expect(screen.getByText("سارا محمدی")).toBeTruthy();
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
  });

  it("M2 — ?tab=days is a plain scroll: neither sheet opens", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: "days" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
    expect(screen.queryByText("تخصیص برنامه")).toBeNull();
    // The days section really is on screen already.
    expect(screen.getByText("روزهای تمرینی")).toBeTruthy();
  });

  it.each([
    ["unknown", "nope"],
    ["empty", ""],
  ])("M6 — %s tab values default to the plain scroll", async (_label, value) => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: value };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
    expect(screen.queryByText("تخصیص برنامه")).toBeNull();
  });

  it("M6 — a duplicated param arrives as an array and the first value wins", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: ["info", "days"] };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    expect(await screen.findByText("اطلاعات برنامه")).toBeTruthy();
  });

  it("M6 — an empty array is not a section and is ignored", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: [] };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
    expect(screen.queryByText("تخصیص برنامه")).toBeNull();
  });
});

describe("card #60 · read-only gate (M3)", () => {
  it("M3 — read-only + info never pops meta, not even when the data lands after mount", async () => {
    // Cold start: the permission bit is unknown, so `info` must wait.
    jest.mocked(usePlanTemplate).mockReturnValue(
      loadingStub() as unknown as ReturnType<typeof usePlanTemplate>,
    );
    jest
      .mocked(useClients)
      .mockReturnValue(queryStub([]) as unknown as ReturnType<typeof useClients>);
    mockParams.current = { id: "tpl-1", tab: "info" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();

    jest.mocked(usePlanTemplate).mockReturnValue(
      queryStub(plan({ can_manage: false })) as unknown as ReturnType<typeof usePlanTemplate>,
    );
    await screen.rerender(wrap(<TrainingBuilderScreen />));

    expect(await screen.findByText("برنامه قدرتی")).toBeTruthy();
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
    // Read-only chrome is what the coach sees instead.
    expect(screen.getByText("فقط مشاهده")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ویرایش اطلاعات" })).toBeNull();
  });

  it("M3 — read-only + trainees still opens the assignment sheet", async () => {
    stubBuilder(plan({ can_manage: false }), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1", tab: "trainees" };

    const screen = await renderScreen(<TrainingBuilderScreen />);

    expect(await screen.findByText("تخصیص برنامه")).toBeTruthy();
    // The manual button is hidden on read-only plans — the shortcut is the
    // only entry point, so it must keep working.
    expect(screen.queryByRole("button", { name: "تخصیص به ورزشکاران" })).toBeNull();
  });

  it("M3 — a read-only plan still lets the coach toggle assignees", async () => {
    stubBuilder(assignablePlan({ can_manage: false }), [client("c1", "سارا محمدی", "ACTIVE")]);
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
    mockParams.current = { id: "tpl-1", tab: "students" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("تخصیص برنامه");

    // Untick the assigned trainee and apply: a read-only plan has no content
    // to flush, but the assignment itself is still allowed.
    await fireEvent.press(screen.getByText("سارا محمدی"));
    await fireEvent.press(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" }));

    await waitFor(() =>
      expect(api.setPlanTemplateAssignments).toHaveBeenCalledWith("org-1", "tpl-1", {
        client_profile_ids: [],
        sync_content: true,
      }),
    );
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
  });
});

describe("card #60 · navigation guards (M4)", () => {
  it("M4 — a pull-to-refresh re-lands without replaying the shortcut or losing edits", async () => {
    const builder = stubBuilder(plan());
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(plan());
    mockParams.current = { id: "tpl-1", tab: "info" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("اطلاعات برنامه");
    await fireEvent.press(first(screen.getAllByLabelText("بستن")));
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();

    // An edit auto-saves, then a refetch that returns the same template.
    await fireEvent.press(first(screen.getAllByRole("button", { name: "افزودن روز" })));
    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(screen.queryByText("ذخیره شد")).toBeNull();

    refetch(builder);
    expect(builder.refetch).toHaveBeenCalledTimes(1);

    // The refetch delivers a fresh object for the same plan id, which must not
    // re-hydrate the editor over the live edit or replay the shortcut.
    jest.mocked(usePlanTemplate).mockReturnValue(
      queryStub(plan()) as unknown as ReturnType<typeof usePlanTemplate>,
    );
    await screen.rerender(wrap(<TrainingBuilderScreen />));

    expect(await screen.findByText("برنامه قدرتی")).toBeTruthy();
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
    expect(screen.getAllByText("۱ روز").length).toBeGreaterThan(0);
  });

  it("M4 — clean back leaves without a prompt", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: "days" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await fireEvent.press(screen.getByRole("button", { name: "بازگشت" }));

    expect(router.back).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("تغییرات ذخیره نشده")).toBeNull();
  });

  it("M4 — dirty back leaves immediately and flushes the pending auto-save", async () => {
    stubBuilder(plan());
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(plan());
    mockParams.current = { id: "tpl-1", tab: "days" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await fireEvent.press(first(screen.getAllByRole("button", { name: "افزودن روز" })));

    await fireEvent.press(screen.getByRole("button", { name: "بازگشت" }));
    expect(router.back).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("تغییرات ذخیره نشده")).toBeNull();
    // The pending edit is flushed to the server instead of holding the coach.
    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });
});

describe("card #60 · one-shot guards (M5)", () => {
  it("M5 — closing the sheet does not reopen it on the next render", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: "info" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("اطلاعات برنامه");
    await fireEvent.press(first(screen.getAllByLabelText("بستن")));

    // Back-nav / re-focus re-renders the mounted screen with ?tab= still set.
    await screen.rerender(wrap(<TrainingBuilderScreen />));
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
  });

  it("M5 — an in-place tab switch does not replay the shortcut", async () => {
    stubBuilder(plan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1", tab: "info" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("اطلاعات برنامه");
    await fireEvent.press(first(screen.getAllByLabelText("بستن")));

    // Same mounted screen, new param: the info shortcut is already spent, so
    // the students shortcut must not fire either.
    mockParams.current = { id: "tpl-1", tab: "students" };
    await screen.rerender(wrap(<TrainingBuilderScreen />));

    expect(screen.queryByText("تخصیص برنامه")).toBeNull();
  });

  it("M5 — a recognised no-op (days) spends the shortcut too", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: "days" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    mockParams.current = { id: "tpl-1", tab: "info" };
    await screen.rerender(wrap(<TrainingBuilderScreen />));

    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();
  });

  it("M5 — a pending info (template still loading) does not spend the shortcut", async () => {
    jest.mocked(usePlanTemplate).mockReturnValue(
      loadingStub() as unknown as ReturnType<typeof usePlanTemplate>,
    );
    jest
      .mocked(useClients)
      .mockReturnValue(queryStub([]) as unknown as ReturnType<typeof useClients>);
    mockParams.current = { id: "tpl-1", tab: "info" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    expect(screen.queryByText("اطلاعات برنامه")).toBeNull();

    jest.mocked(usePlanTemplate).mockReturnValue(
      queryStub(plan()) as unknown as ReturnType<typeof usePlanTemplate>,
    );
    await screen.rerender(wrap(<TrainingBuilderScreen />));

    expect(await screen.findByText("اطلاعات برنامه")).toBeTruthy();
  });
});

describe("card #60 · no save/assign delta (#65 boundary)", () => {
  it("opening a shortcut sheet never saves or assigns", async () => {
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1", tab: "students" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("تخصیص برنامه");
    await fireEvent.press(screen.getByText("سارا محمدی"));

    // Opening the shortcut and toggling a row only changes the pending
    // selection — nothing is written until the explicit apply.
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
  });

  it("auto-saves the full payload after an edit and never navigates", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // The footer save button is gone: edits persist on their own.
    expect(screen.queryByRole("button", { name: "ذخیره و تخصیص" })).toBeNull();
    expect(screen.queryByRole("button", { name: "ذخیره برنامه" })).toBeNull();

    // Switching the schedule mode is an edit; the debounced PATCH carries the
    // whole document and no assignment write is fired.
    await fireEvent.press(screen.getByRole("button", { name: "برنامه آزاد" }));
    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2500 });
    const [, templateId, payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      Record<string, unknown>,
    ];
    expect(templateId).toBe("tpl-1");
    expect(payload).toMatchObject({
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      description: "",
      schedule_mode: "FLEXIBLE",
    });
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });

  it("keeps the plan's schedule mode when auto-saving", async () => {
    // A WEEKLY plan must carry its mode through untouched instead of resetting
    // it to the FLEXIBLE default (card #162: two modes only).
    const weekly = assignablePlan({
      schedule_mode: "WEEKLY",
      days: [
        {
          id: "day-1",
          day_number: 1,
          name: "روز اول",
          order_index: 0,
          weekday: 0,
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
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(weekly);
    stubBuilder(weekly, [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "برنامه قدرتی ۲");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2500 });
    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      { schedule_mode: string; days: { weekday: number | null }[] },
    ];
    expect(payload.schedule_mode).toBe("WEEKLY");
    expect(payload.days[0]?.weekday).toBe(0);
  });

  it("keeps every save affordance hidden on a read-only plan", async () => {
    stubBuilder(plan({ can_manage: false }));
    mockParams.current = { id: "tpl-1", tab: "days" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    expect(screen.queryByRole("button", { name: "ذخیره برنامه" })).toBeNull();
    expect(screen.queryByRole("button", { name: "ذخیره و تخصیص" })).toBeNull();
    expect(screen.queryByRole("button", { name: "ویرایش اطلاعات" })).toBeNull();
  });
});
