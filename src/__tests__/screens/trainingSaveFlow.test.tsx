/**
 * Mobile half of card #155 — trainee-assignment apply contract.
 *
 * The builder no longer has a Save button and no longer mirrors a local draft:
 * content auto-saves to the server on its own, so the one explicit write left
 * is the assignment reconcile. The #65 "save-and-assign → library redirect" is
 * superseded; the sheet applies, closes and stays on the editor.
 *
 *   A1 — apply sends the full desired set with sync_content: true and closes
 *        the sheet with a success snackbar (no navigation, no content PATCH).
 *   A2 — a pending invalid content edit blocks the apply (no PUT) and names
 *        the reason inside the sheet.
 *   A3 — a failed PUT keeps the sheet open with the mapped message, keeps the
 *        pending selection, and a second tap retries the identical payload.
 *   A4 — with no roster difference the apply action is disabled.
 *   A5 — source contract: the flush precedes the PUT, no save button remains,
 *        and toggling a row never writes.
 */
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

const flushAsync = async () => {
  await act(async () => {
    await Promise.resolve();
  });
};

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

describe("A1 — applying the roster is the one explicit write", () => {
  it("sends the full set with sync_content and closes the sheet without navigating", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی"), client("c2", "مینا رضایی")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // There is no footer save button any more.
    expect(screen.queryByRole("button", { name: "ذخیره و تخصیص" })).toBeNull();
    expect(screen.queryByRole("button", { name: "ذخیره برنامه" })).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "تخصیص به ورزشکاران" }));
    await screen.findByText("تخصیص برنامه");

    // Apply is disabled until the selection really changes.
    expect(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" })).toBeDisabled();

    await fireEvent.press(screen.getByText("مینا رضایی"));
    await fireEvent.press(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" }));

    await waitFor(() =>
      expect(api.setPlanTemplateAssignments).toHaveBeenCalledWith("org-1", "tpl-1", {
        client_profile_ids: ["c1", "c2"],
        sync_content: true,
      }),
    );
    await flushAsync();
    expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(1);
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(screen.queryByText("تخصیص برنامه")).toBeNull();
    expect(await screen.findByText("تخصیص شاگردان اعمال شد.")).toBeTruthy();
    // Never ejects the coach back to the library.
    expect(router.replace).not.toHaveBeenCalled();
    expect(router.push).not.toHaveBeenCalled();
  });
});

describe("A2 — unflushed invalid content blocks the assignment", () => {
  it("keeps the sheet open, explains the reason and sends no PUT", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی"), client("c2", "مینا رضایی")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // Clear the title: the editor is now invalid, so auto-save is blocked.
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));
    // The sheet stays open on invalid meta and names the reason.
    expect(await screen.findByText("عنوان برنامه را وارد کنید.")).toBeTruthy();
    expect(screen.getByText("اطلاعات برنامه")).toBeTruthy();
    await fireEvent.press(screen.getAllByLabelText("بستن")[0]!);

    await fireEvent.press(screen.getByRole("button", { name: "تخصیص به ورزشکاران" }));
    await screen.findByText("تخصیص برنامه");
    await fireEvent.press(screen.getByText("مینا رضایی"));
    await fireEvent.press(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" }));

    expect(
      await screen.findByText(
        "پیش از تخصیص شاگردان، خطاهای برنامه را برطرف کنید تا محتوای ذخیره‌شده به‌روز باشد.",
      ),
    ).toBeTruthy();
    expect(api.setPlanTemplateAssignments).not.toHaveBeenCalled();
    expect(api.updatePlanTemplate).not.toHaveBeenCalled();
    expect(screen.getByText("تخصیص برنامه")).toBeTruthy();
  });
});

describe("A3 — a failed assignment PUT keeps the pending selection for a retry", () => {
  it("shows the mapped error, stays open, and the retry re-sends the same list", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest
      .mocked(api.setPlanTemplateAssignments)
      .mockRejectedValueOnce(new Error("ارتباط با سرور برقرار نشد."))
      .mockResolvedValueOnce(undefined as never);
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی"), client("c2", "مینا رضایی")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "تخصیص به ورزشکاران" }));
    await screen.findByText("تخصیص برنامه");
    await fireEvent.press(screen.getByText("مینا رضایی"));
    await fireEvent.press(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" }));

    expect(
      await screen.findByText(
        "اعمال تخصیص شاگردان انجام نشد: ارتباط با سرور برقرار نشد.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("تخصیص برنامه")).toBeTruthy();
    expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(1);
    expect(router.replace).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" }));

    await waitFor(() => expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(2));
    const calls = jest.mocked(api.setPlanTemplateAssignments).mock.calls;
    expect(calls[1]?.[2]).toEqual(calls[0]?.[2]);
    expect(calls[1]?.[2]).toEqual({ client_profile_ids: ["c1", "c2"], sync_content: true });
    await waitFor(() => expect(screen.queryByText("تخصیص برنامه")).toBeNull());
  });
});

describe("A4 — with no roster difference the apply action is disabled", () => {
  it("disables apply until a toggle creates a diff", async () => {
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی"), client("c2", "مینا رضایی")]);
    mockParams.current = { id: "tpl-1" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await fireEvent.press(screen.getByRole("button", { name: "تخصیص به ورزشکاران" }));
    await screen.findByText("تخصیص برنامه");

    expect(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" })).toBeDisabled();

    await fireEvent.press(screen.getByText("مینا رضایی"));
    expect(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" })).toBeEnabled();
  });
});

describe("A5 — source contract", () => {
  it("flushes pending content before the PUT; toggling a row writes nothing", () => {
    const fs = require("fs") as { readFileSync(path: string, encoding: string): string };
    const path = require("path") as { join(...parts: string[]): string };
    const source = fs.readFileSync(
      path.join(process.cwd(), "src/app/training/builder/[id].tsx"),
      "utf8",
    );

    const apply = source.slice(source.indexOf("const applyAssignment"), source.indexOf("if (query.isLoading)"));
    const flushAt = apply.indexOf("await flushAutoSave()");
    const putAt = apply.indexOf("api.setPlanTemplateAssignments(");
    expect(flushAt).toBeGreaterThan(-1);
    expect(putAt).toBeGreaterThan(flushAt);
    expect(apply).toContain("sync_content: true");
    expect(apply).toContain('if (!flushed) {');

    expect(source).not.toContain("ذخیره و تخصیص");
    expect(source).not.toContain("ذخیره برنامه");
    expect(source).not.toContain("router.replace(");
    const toggles = [...source.matchAll(/setAssignees\(/g)];
    expect(toggles.length).toBeGreaterThan(0);
    const toggle = source.slice(source.indexOf("const [assignees, setAssignees]"), source.indexOf("setServerAssignees(ids)"));
    expect(toggle).not.toContain("api.");
  });
});
