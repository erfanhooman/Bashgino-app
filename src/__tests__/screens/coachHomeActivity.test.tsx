/**
 * Card #52 — coach desk activity badges and polling discipline.
 *
 * T1  each roster card carries the backend activity badge and the
 *     Jalali/relative last-workout line; an unknown or historical value never
 *     renders a raw backend string.
 * T2  the desk polls only while focused (45s); a blurred desk passes `false`
 *     so a backgrounded phone does not keep hitting the API.
 * T3  one pull-to-refresh invalidates the desk, the roster and every open
 *     dossier, so a badge cannot survive on a screen the coach already left.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render } from "@testing-library/react-native";
import { useIsFocused } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { CoachHome } from "@/features/dashboard/CoachHome";
import { useClients, useDashboardSummary } from "@/hooks/queries";
import { ThemeProvider } from "@/theme";
import type { ClientProfile, DashboardSummary } from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useIsFocused: jest.fn(() => true),
}));

jest.mock("@/store/session", () => ({
  useOrgId: () => "org-1",
  useSession: (selector: (state: { user: { full_name: string } }) => unknown) =>
    selector({ user: { full_name: "علی رضایی" } }),
}));

jest.mock("@/hooks/queries", () => ({
  useClients: jest.fn(),
  useDashboardSummary: jest.fn(),
}));

// The utility header is chrome (unread badge + account sheet), not part of the
// desk's activity contract.
jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

// The native RefreshControl drops its callback on the host node, so the screen
// frame is stubbed with a pressable that calls the same `onRefresh` prop. The
// invalidation wiring under test is CoachHome's, not the ScrollView's.
jest.mock("@/components/AppScreen", () => ({
  AppScreen: ({ children, onRefresh }: { children: ReactNode; onRefresh?: () => void }) => {
    const { Pressable, View } = require("react-native");
    return (
      <View>
        {onRefresh ? <Pressable testID="coach-refresh" onPress={onRefresh} /> : null}
        {children}
      </View>
    );
  },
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
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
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

function localIso(hour: number, minute = 0): string {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute).toISOString();
}

function client(overrides: Partial<ClientProfile> & Pick<ClientProfile, "id" | "status">): ClientProfile {
  const base: ClientProfile = {
    id: overrides.id,
    organization: "org-1",
    status: overrides.status,
    notes: null,
    user: { full_name: `ورزشکار ${overrides.id}` } as ClientProfile["user"],
    primary_coach: null,
    workout_status: "idle",
    last_workout_completed_at: null,
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  };
  return { ...base, ...overrides };
}

function summary(): DashboardSummary {
  return {
    week: { from: "2026-11-21", to: "2026-11-27" },
    workouts_logged: 14,
    active_plans: 6,
    active_clients: 3,
    total_clients: 4,
    pending_clients: 1,
    recent_completions: [],
  };
}

beforeEach(() => {
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  jest.clearAllMocks();
  jest.mocked(useIsFocused).mockReturnValue(true);
  jest.mocked(useDashboardSummary).mockReturnValue(
    queryStub(summary()) as unknown as ReturnType<typeof useDashboardSummary>,
  );
  jest.mocked(useClients).mockReturnValue(
    queryStub([
      client({ id: "c1", status: "ACTIVE", workout_status: "completed_today", last_workout_completed_at: localIso(18, 30) }),
      client({ id: "c2", status: "ACTIVE", workout_status: "idle", last_workout_completed_at: localIso(9, 0) }),
      client({ id: "c3", status: "ACTIVE", workout_status: "in_progress" }),
      client({ id: "c4", status: "ARCHIVED", workout_status: "completed_today", last_workout_completed_at: localIso(7, 0) }),
    ]) as unknown as ReturnType<typeof useClients>,
  );
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

describe("card #52 · coach desk roster cards", () => {
  it("T1 — renders all three activity states and the last-workout line", async () => {
    const screen = await renderScreen(<CoachHome />);

    await screen.findByText("امروز تمرین کرده");
    expect(screen.getByText("امروز تمرینی ثبت نشده")).toBeTruthy();
    // The third value is historical-only today, but must render honestly if
    // the API ever carries it — never a raw "in_progress" string.
    expect(screen.getByText("در حال تمرین")).toBeTruthy();
    expect(screen.queryByText("in_progress")).toBeNull();
    expect(screen.getAllByText(/^آخرین تمرین:/)).toHaveLength(2);
    expect(screen.getByText("هنوز تمرینی ثبت نشده است")).toBeTruthy();
    // Archived trainees never leak into the four-card preview.
    expect(screen.queryByText("ورزشکار c4")).toBeNull();
  });

  it("T2 — polls every 45s while focused, and not at all while blurred", async () => {
    await renderScreen(<CoachHome />);

    expect(useDashboardSummary).toHaveBeenCalledWith("org-1", { refetchInterval: 45_000 });
    expect(useClients).toHaveBeenCalledWith("org-1", { refetchInterval: 45_000 });

    queryClient.clear();
    jest.mocked(useIsFocused).mockReturnValue(false);
    await renderScreen(<CoachHome />);

    expect(useDashboardSummary).toHaveBeenLastCalledWith("org-1", { refetchInterval: false });
    expect(useClients).toHaveBeenLastCalledWith("org-1", { refetchInterval: false });
  });

  it("T3 — pull-to-refresh invalidates the dashboard, roster and dossier keys", async () => {
    const invalidate = jest.spyOn(queryClient, "invalidateQueries");
    const screen = await renderScreen(<CoachHome />);

    // The RN test renderer exposes host elements only; the scroll view's
    // refresh control is stubbed above with a stable testID.
    const refresh = screen.getByTestId("coach-refresh");
    await act(async () => {
      await fireEvent.press(refresh);
    });

    // One pull, three surfaces: a badge changed on the desk is stale on the
    // roster and in any open dossier too.
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["dashboard", "org-1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["clients", "org-1"] });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ["client", "org-1"] });
  });
});
