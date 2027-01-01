/**
 * Card #52 — dossier activity header and workout timeline.
 *
 * T1  the header carries the same activity badge + relative last-workout line
 *     as the roster, from the same server-derived fields.
 * T2  the training history tab is completion-ordered (not started_at-ordered)
 *     and highlights exactly the rows whose `completed_at` is today — including
 *     a session that started last night and finished after midnight.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, within } from "@testing-library/react-native";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import ClientDetailScreen from "@/app/clients/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClientDetail, useOrgCoaches, useTrainingPlans } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import type { ClientDetail, WorkoutSessionSummary } from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ id: "client-1" }),
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/queries", () => ({
  useClientDetail: jest.fn(),
  useOrgCoaches: jest.fn(),
  useTrainingPlans: jest.fn(),
}));

jest.mock("@/services/api/endpoints", () => ({
  getWorkoutSessions: jest.fn(),
  getNutritionPlans: jest.fn(),
  getNutritionLogs: jest.fn(),
  getMeasurements: jest.fn(),
  getProgressPhotos: jest.fn(),
  updateClient: jest.fn(),
  assignCoach: jest.fn(),
  archiveClient: jest.fn(),
  submitPhotoFeedback: jest.fn(),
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

function localIso(dayOffset: number, hour: number, minute = 0): string {
  const now = new Date();
  return new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + dayOffset,
    hour,
    minute,
  ).toISOString();
}

function detail(overrides: Partial<ClientDetail> = {}): ClientDetail {
  return {
    id: "client-1",
    organization: "org-1",
    status: "ACTIVE",
    notes: null,
    user: {
      id: "user-1",
      full_name: "سارا محمدی",
      email: null,
      phone_number: "09121234567",
      is_active: true,
      is_platform_admin: false,
      onboarding_status: "ACTIVE",
      onboarding_step: 0,
      phone_verified: true,
      role: "CLIENT",
      account_type: null,
      last_login_at: null,
      created_at: "2026-10-01T00:00:00Z",
      profile: null,
    },
    primary_coach: null,
    workout_status: "completed_today",
    last_workout_completed_at: localIso(0, 12, 0),
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
    ...overrides,
  };
}

function session(
  id: string,
  name: string,
  startedAt: string,
  completedAt: string,
): WorkoutSessionSummary {
  return {
    id,
    client_profile: "client-1",
    plan_day_id: null,
    plan_day_name: name,
    plan_name: "برنامه قدرتی",
    started_at: startedAt,
    completed_at: completedAt,
    status: "COMPLETED",
    client_notes: null,
    set_count: 9,
    completed_set_count: 9,
    exercise_count: 3,
    duration_minutes: 60,
    duration_seconds: 3600,
    total_volume_kg: 1200,
  };
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  jest.clearAllMocks();

  jest.mocked(useClientDetail).mockReturnValue(
    queryStub(detail()) as unknown as ReturnType<typeof useClientDetail>,
  );
  jest.mocked(useOrgCoaches).mockReturnValue(
    queryStub([]) as unknown as ReturnType<typeof useOrgCoaches>,
  );
  jest.mocked(useTrainingPlans).mockReturnValue(
    queryStub([]) as unknown as ReturnType<typeof useTrainingPlans>,
  );

  // Deliberately unsorted: the timeline must order by completed_at itself.
  jest.mocked(api.getWorkoutSessions).mockResolvedValue([
    session("s-old", "هفته پیش", localIso(-5, 9), localIso(-5, 10)),
    session("s-midnight", "شب گذشته", localIso(-1, 23, 50), localIso(0, 0, 20)),
    session("s-morning", "صبح امروز", localIso(0, 9), localIso(0, 10)),
  ]);
  jest.mocked(api.getNutritionPlans).mockResolvedValue([]);
  jest.mocked(api.getNutritionLogs).mockResolvedValue([]);
  jest.mocked(api.getMeasurements).mockResolvedValue([]);
  jest.mocked(api.getProgressPhotos).mockResolvedValue([]);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

describe("card #52 · dossier activity + timeline", () => {
  it("T1 — header shows the activity badge and the relative last-workout line", async () => {
    const screen = await renderScreen(<ClientDetailScreen />);

    await screen.findByText("سارا محمدی");
    expect(screen.getByText("امروز تمرین کرده")).toBeTruthy();
    expect(screen.getByText(/^آخرین تمرین:/)).toBeTruthy();
  });

  it("T2 — history is completion-ordered and only today's completions are highlighted", async () => {
    const screen = await renderScreen(<ClientDetailScreen />);
    await screen.findByText("سارا محمدی");

    await fireEvent.press(screen.getByRole("tab", { name: /تاریخچه تمرین/ }));
    await screen.findByTestId("dossier-session-s-midnight");

    // Coach scope is `client_id` on the wire (the backend's `_client_for_request`
    // reads that name; `?client=` is silently ignored and yields an empty list).
    expect(api.getWorkoutSessions).toHaveBeenCalledWith("org-1", { clientId: "client-1" });

    const rows = screen.getAllByTestId(/^dossier-session-/);
    expect(rows).toHaveLength(3);
    const [firstRow, secondRow, thirdRow] = rows;
    if (!firstRow || !secondRow || !thirdRow) throw new Error("expected three session rows");

    const first = within(firstRow);
    const second = within(secondRow);
    const third = within(thirdRow);

    // Completion-first: today 10:00 > today 00:20 > five days ago.
    expect(first.getByText("صبح امروز")).toBeTruthy();
    expect(second.getByText("شب گذشته")).toBeTruthy();
    expect(third.getByText("هفته پیش")).toBeTruthy();

    // The midnight-crossing session is highlighted by completed_at, not by its
    // yesterday started_at; the old row is never highlighted.
    expect(first.getByText("امروز")).toBeTruthy();
    expect(second.getByText("امروز")).toBeTruthy();
    expect(third.queryByText("امروز")).toBeNull();
  });
});
