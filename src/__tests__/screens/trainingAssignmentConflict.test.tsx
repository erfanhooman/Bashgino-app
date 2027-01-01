/**
 * Card #168 — one ACTIVE plan per trainee (mobile builder).
 *
 * The picker flags trainees with an active plan, the 409 ACTIVE_PLAN_EXISTS
 * opens the confirmation sheet, and confirming resends `confirm_supersede`.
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

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn(), setParams: jest.fn() },
  useLocalSearchParams: () => ({ id: "tpl-1" }),
}));
jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));
jest.mock("@/hooks/useRequireRole", () => ({ useRequireRole: jest.fn() }));
jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));
jest.mock("@/hooks/queries", () => ({ useClients: jest.fn(), usePlanTemplate: jest.fn() }));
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

const template = {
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
      name: "روز اول",
      order_index: 0,
      weekday: 0,
      exercises: [
        {
          id: "row-1",
          exercise: "ex-1",
          exercise_name: "پرس سینه",
          order_index: 1,
          target_sets: 3,
          target_reps: "10",
          rest_interval_seconds: 90,
          superset_group: null,
        },
      ],
    },
  ],
  assignments: [],
  created_at: "2026-11-01T00:00:00Z",
  updated_at: "2026-11-01T00:00:00Z",
} as unknown as PlanTemplate;

const clients = [
  {
    id: "client-1",
    status: "ACTIVE",
    user: { full_name: "علی رضایی" },
    active_plan: { id: "plan-old", name: "برنامه قبلی" },
  },
];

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

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  jest.clearAllMocks();
  jest.mocked(usePlanTemplate).mockReturnValue({
    data: template,
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof usePlanTemplate>);
  jest.mocked(useClients).mockReturnValue({
    data: clients,
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useClients>);
  jest.mocked(api.getPlanTemplates).mockResolvedValue([]);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

test("assigning over an active plan shows the warning and resends with confirm_supersede", async () => {
  const conflict = Object.assign(new Error("conflict"), {
    code: "ACTIVE_PLAN_EXISTS",
    fieldErrors: {
      conflicts: [
        {
          client_profile_id: "client-1",
          client_name: "علی رضایی",
          plan_id: "plan-old",
          plan_name: "برنامه قبلی",
        },
      ],
    },
  });
  jest.mocked(api.setPlanTemplateAssignments).mockRejectedValueOnce(conflict);
  jest.mocked(api.setPlanTemplateAssignments).mockResolvedValueOnce({
    ...template,
    assignments: [{ client_profile: "client-1", client_name: "علی رضایی", plan_id: "plan-new", status: "ACTIVE" }],
    changes: { added: 1, updated: 0, removed: 0 },
  } as never);

  const screen = await renderScreen(<TrainingBuilderScreen />);
  await screen.findByText("برنامه قدرتی");
  await fireEvent.press(screen.getByRole("button", { name: "تخصیص به ورزشکاران" }));
  expect(await screen.findByText("برنامه فعال: برنامه قبلی")).toBeTruthy();
  await fireEvent.press(screen.getByText("علی رضایی"));
  await fireEvent.press(screen.getByRole("button", { name: "اعمال تخصیص شاگردان" }));

  expect(await screen.findByText("شاگرد برنامه فعال دارد")).toBeTruthy();
  expect(screen.getAllByText("برنامه قبلی").length).toBeGreaterThanOrEqual(1);

  await fireEvent.press(screen.getByRole("button", { name: "جایگزینی برنامه فعال" }));
  await waitFor(() => expect(api.setPlanTemplateAssignments).toHaveBeenCalledTimes(2));
  const firstPayload = jest.mocked(api.setPlanTemplateAssignments).mock.calls[0]?.[2];
  const secondPayload = jest.mocked(api.setPlanTemplateAssignments).mock.calls[1]?.[2];
  expect(firstPayload).not.toHaveProperty("confirm_supersede");
  expect(secondPayload).toMatchObject({
    client_profile_ids: ["client-1"],
    sync_content: true,
    confirm_supersede: true,
  });
});
