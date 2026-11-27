/**
 * Mobile half of card #65 — the save / assign / partial-failure contract.
 *
 * The web builder distinguishes three outcomes and the phone must match:
 *
 *   - a completed save-and-assign (or a new plan) replaces the editor with the
 *     Training library and a one-shot `?saved=` name;
 *   - a plain content save stays on the editor with a snackbar;
 *   - a content PATCH that succeeded followed by a rejected assignment PUT is a
 *     PARTIAL save: the coach is told the plan itself is safe, the draft stays
 *     dirty, and nothing navigates.
 *
 * M4–M8 pin those outcomes, the `?saved=` consumption in the library and the
 * double-tap guard; the pre-save `?tab=` zero-write guarantee stays pinned in
 * trainingBuilderTab.test.tsx (card #60 boundary).
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import type { TestInstance } from "test-renderer";

import TrainingLibraryScreen from "@/app/(app)/training/index";
import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import type { ClientProfile, PlanTemplate } from "@bashgino/types";

const mockParams: { current: Record<string, string | string[] | undefined> } = { current: {} };

jest.mock("expo-router", () => ({
  router: {
    push: jest.fn(),
    replace: jest.fn(),
    back: jest.fn(),
    // The real router rewrites the current URL; the stand-in applies the same
    // change to the param object the screen reads, so `?saved=` really is gone.
    setParams: jest.fn((next: Record<string, unknown>) => {
      Object.assign(mockParams.current, next);
    }),
  },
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

/** A promise the spec can settle after asserting the in-flight state. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * RNTL v14 exposes host elements only, but `fireEvent` reaches a composite
 * `onPress` by walking the fiber. Do the same and invoke it directly: this is
 * the only way to model a tap that lands in the frame before the disabled
 * state renders (#65 M6), when the explicit `isPending` guard is the sole
 * defence. Test-only access to the renderer's unstable fiber API.
 */
function pressHandler(instance: TestInstance): () => void {
  let fiber = instance.unstable_fiber;
  while (fiber) {
    if (typeof fiber.memoizedProps?.onPress === "function") {
      return fiber.memoizedProps.onPress as () => void;
    }
    if (!fiber.return || typeof fiber.return.type === "string") break;
    fiber = fiber.return;
  }
  throw new Error("no press handler above the host element");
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

describe("card #65 · partial save (M4)", () => {
  it("M4 — a rejected assignment after a saved PATCH says the content is saved, stays and keeps the draft dirty", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest
      .mocked(api.setPlanTemplateAssignments)
      .mockRejectedValue(new Error("ارتباط با سرور برقرار نشد."));
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(await screen.findByRole("button", { name: "ذخیره و تخصیص" }));

    // Web parity (L345-351): the plan is saved; only the assignment failed.
    expect(
      await screen.findByText(
        "برنامه ذخیره شد، اما تخصیص شاگردان انجام نشد: ارتباط با سرور برقرار نشد.",
      ),
    ).toBeTruthy();
    expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1);
    expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(1);
    // A partial save never redirects and the draft stays visibly dirty.
    expect(router.replace).not.toHaveBeenCalled();
    expect(screen.getByText("ذخیره نشده")).toBeTruthy();
  });
});

describe("card #65 · ?saved= consumption (M5)", () => {
  it("M5 — clears ?saved= after the toast so a fresh visit cannot re-toast", async () => {
    const savedName = "برنامه قدرتی";
    mockParams.current = { saved: savedName };

    const screen = await renderScreen(<TrainingLibraryScreen />);
    await screen.findByText("هنوز برنامه‌ای نساخته‌اید");

    expect(await screen.findByText(`برنامه «${savedName}» ذخیره شد.`)).toBeTruthy();
    expect(router.setParams).toHaveBeenCalledWith({ saved: undefined });
    expect(router.setParams).toHaveBeenCalledTimes(1);
    // The router applied the clear, so the current URL no longer carries the
    // one-shot param (acceptance-4: a refresh cannot replay the toast).
    expect(mockParams.current.saved).toBeUndefined();
  });
});

describe("card #65 · in-flight guard (M6)", () => {
  it("M6 — a second tap while the save is pending sends no second PATCH/PUT pair", async () => {
    const content = deferred<PlanTemplate>();
    const assignment = deferred<unknown>();
    jest.mocked(api.updatePlanTemplate).mockReturnValue(content.promise);
    jest.mocked(api.setPlanTemplateAssignments).mockReturnValue(assignment.promise);
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    const saveButton = await screen.findByRole("button", { name: "ذخیره و تخصیص" });
    await fireEvent.press(saveButton);
    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1));

    // The footer is disabled while pending…
    expect(saveButton).toBeDisabled();
    // …but a same-frame tap can still reach the handler (the disabled state has
    // not rendered yet). The explicit `isPending` guard is the sole defence.
    const sameFrameTap = pressHandler(saveButton);
    await act(async () => {
      sameFrameTap();
    });
    expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1);
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();

    await act(async () => {
      content.resolve(assignablePlan());
    });
    await waitFor(() => expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(1));
    await act(async () => {
      assignment.resolve(undefined);
    });

    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
    expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1);
    expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(1);
  });
});

describe("card #65 · offline mid-save (M7)", () => {
  it("M7 — an offline assignment failure keeps the draft and a retry calls each endpoint once", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest
      .mocked(api.setPlanTemplateAssignments)
      .mockRejectedValueOnce(new Error("اتصال اینترنت بررسی شود."))
      .mockResolvedValueOnce(undefined as never);
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // A real draft edit, so "intact" is observable after the failure.
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(
      await screen.findByDisplayValue("برنامه قدرتی"),
      "برنامه قدرتی — آفلاین",
    );
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    await fireEvent.press(await screen.findByRole("button", { name: "ذخیره و تخصیص" }));

    expect(
      await screen.findByText(
        "برنامه ذخیره شد، اما تخصیص شاگردان انجام نشد: اتصال اینترنت بررسی شود.",
      ),
    ).toBeTruthy();
    expect(router.replace).not.toHaveBeenCalled();
    // The draft survived: edited title and dirty marker are still on screen.
    expect(screen.getByText("برنامه قدرتی — آفلاین")).toBeTruthy();
    expect(screen.getByText("ذخیره نشده")).toBeTruthy();

    // Retry: one fresh PATCH + one fresh PUT for this attempt, then the normal
    // save-and-assign redirect.
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره و تخصیص" }));

    await waitFor(() => expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(2));
    expect(api.updatePlanTemplate).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));
  });
});

describe("card #65 · ?tab= interplay (M8)", () => {
  it("M8 — a ?tab= entry writes nothing pre-save and never leaks into the post-save URL", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی", "ACTIVE")]);
    mockParams.current = { id: "tpl-1", tab: "students" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("تخصیص برنامه");

    // Opening the shortcut sheet is navigation only — no API call.
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("button", { name: "ثبت تخصیص" }));
    await fireEvent.press(await screen.findByRole("button", { name: "ذخیره و تخصیص" }));

    await waitFor(() => expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith(
        `/training?saved=${encodeURIComponent("برنامه قدرتی")}`,
      ),
    );

    // Replace (not push) removes the `?tab=` editor from the stack, so Back
    // cannot reopen the shortcut sheet, and the URL carries `saved` only.
    const [target] = jest.mocked(router.replace).mock.calls[0] as unknown as [string];
    expect(target).not.toContain("tab=");
    expect(target).not.toContain("builder");
    expect(router.push).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });
});
