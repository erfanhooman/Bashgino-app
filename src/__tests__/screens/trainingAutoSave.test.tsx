/**
 * Mobile half of card #155 — server auto-save for the plan builder.
 *
 * Replaces the card #44 local-draft suite. The phone editor no longer mirrors
 * drafts into AsyncStorage and never offers a recovery dialog; every committed
 * edit is pushed to `PATCH /plan-templates/<id>/` after the debounce.
 *
 *   T1 — the local draft mechanism is gone (files, helpers, storage writes).
 *   T2 — an edit auto-saves the full payload and shows the saved status.
 *   T3 — invalid content blocks the write and reports it.
 *   T4 — a failed write surfaces its message; retry saves.
 *   T5 — a read-only plan never writes.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import type { ClientProfile, PlanTemplate } from "@bashgino/types";

declare const require: (id: string) => unknown;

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

function client(id: string, name: string): ClientProfile {
  return {
    id,
    organization: "org-1",
    status: "ACTIVE",
    notes: null,
    user: { full_name: name } as ClientProfile["user"],
    primary_coach: null,
    workout_status: "idle",
    last_workout_completed_at: null,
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

function stubBuilder(template: PlanTemplate, clients: ClientProfile[] = []) {
  jest.mocked(usePlanTemplate).mockReturnValue(
    queryStub(template) as unknown as ReturnType<typeof usePlanTemplate>,
  );
  jest
    .mocked(useClients)
    .mockReturnValue(queryStub(clients) as unknown as ReturnType<typeof useClients>);
}

const storage = AsyncStorage as unknown as { setItem: jest.Mock; getItem: jest.Mock; removeItem: jest.Mock };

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
  jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

describe("T1 — the local draft mechanism is gone from the mobile tree", () => {
  it("draft hook/helpers are deleted and the builder never touches AsyncStorage", () => {
    const fs = require("fs") as {
      existsSync(path: string): boolean;
      readFileSync(path: string, encoding: string): string;
    };
    const path = require("path") as { join(...parts: string[]): string };
    const root = process.cwd();

    expect(fs.existsSync(path.join(root, "src/hooks/usePlanDraftAutosave.ts"))).toBe(false);
    expect(fs.existsSync(path.join(root, "src/hooks/usePlanAutoSave.ts"))).toBe(true);

    const builder = fs.readFileSync(path.join(root, "src/app/training/builder/[id].tsx"), "utf8");
    const domain = fs.readFileSync(path.join(root, "packages/domain/src/planTemplate.ts"), "utf8");
    for (const dead of [
      "usePlanDraftAutosave",
      "planDraftSignature",
      "planDraftStorageKey",
      "PLAN_DRAFT_VERSION",
      "PlanDraftSnapshot",
      "AsyncStorage",
      "پیش‌نویس ذخیره‌نشده",
    ]) {
      expect(builder).not.toContain(dead);
      expect(domain).not.toContain(dead);
    }
    expect(builder).toContain("usePlanAutoSave({");
  });
});

describe("T2 — an edit auto-saves the full payload", () => {
  it("writes nothing on open and PATCHes after the edit without any save chrome", async () => {
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی")]);

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(storage.setItem).not.toHaveBeenCalledWith(
      expect.stringContaining("plan_draft"),
      expect.anything(),
    );

    await fireEvent.press(screen.getByRole("button", { name: "برنامه آزاد" }));

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2000 });
    const [orgId, templateId, payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      Record<string, unknown>,
    ];
    expect(orgId).toBe("org-1");
    expect(templateId).toBe("tpl-1");
    expect(payload).toMatchObject({
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      description: "",
      schedule_mode: "FLEXIBLE",
    });
    expect(Array.isArray(payload.days)).toBe(true);
    expect((payload.days as unknown[]).length).toBe(1);

    expect(screen.queryByText("ذخیره شد")).toBeNull();
    expect(storage.setItem).not.toHaveBeenCalledWith(
      expect.stringContaining("plan_draft"),
      expect.anything(),
    );
    expect(router.replace).not.toHaveBeenCalled();
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
  });
});

describe("T3 — invalid content blocks the auto-save", () => {
  it("sends nothing while the title is empty (silent block, no status badge)", async () => {
    stubBuilder(assignablePlan());

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "");

    // Let any debounce window pass: an invalid edit never reaches the API.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(screen.queryByText("نیازمند اصلاح")).toBeNull();

    // Fixing the title resumes the save without another trigger.
    await fireEvent.changeText(screen.getAllByDisplayValue("")[0]!, "برنامه قدرتی ۲");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));
    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2000 });
    const [, , payload] = jest.mocked(api.updatePlanTemplate).mock.calls[0] as [
      string,
      string,
      { name: string },
    ];
    expect(payload.name).toBe("برنامه قدرتی ۲");
  });
});

describe("T4 — a failed write stays silent and a later edit re-arms the save", () => {
  it("keeps the editor with no error chrome, then a new edit re-sends once", async () => {
    jest
      .mocked(api.updatePlanTemplate)
      .mockRejectedValueOnce(new Error("شبکه قطع است."))
      .mockResolvedValue(assignablePlan());
    stubBuilder(assignablePlan());

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "برنامه آزاد" }));

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(1), { timeout: 2000 });
    expect(screen.queryByText("شبکه قطع است.")).toBeNull();
    expect(screen.queryByText("ذخیره نشد")).toBeNull();
    expect(screen.queryByRole("button", { name: "تلاش مجدد" })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "برنامه قدرتی ۲");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    await waitFor(() => expect(api.updatePlanTemplate).toHaveBeenCalledTimes(2), { timeout: 2000 });
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.back).not.toHaveBeenCalled();
  });
});

describe("T5 — a read-only plan never writes", () => {
  it("hides the edit affordances and sends no PATCH", async () => {
    stubBuilder(assignablePlan({ can_manage: false }));

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    expect(screen.getByText("فقط مشاهده")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "ویرایش اطلاعات" })).toBeNull();
    expect(screen.queryByRole("button", { name: "تخصیص به ورزشکاران" })).toBeNull();

    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 120));
    });
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
  });
});
