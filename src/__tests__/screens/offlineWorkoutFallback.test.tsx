/**
 * T6 — airplane mode reads the pack, not an ErrorState.
 *
 * The live query is mocked as paused/failed (no data, no error, exactly what
 * TanStack Query returns while `onlineManager` is offline). Both the overview
 * and the guided runner must still render the stored prescription:
 * - the overview lists the day without the "این جلسه بارگذاری نشد" dead end;
 * - the runner builds its flow from the pack, so a timed exercise counts down
 *   and a missing artwork URL falls back to the placeholder instead of a broken
 *   box.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, render, screen } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import WorkoutDayScreen from "@/app/workout/[dayId]";
import WorkoutHubScreen from "@/app/(app)/workout/index";
import SessionScreen from "@/app/session/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import {
  useTodayWorkout,
  useWorkoutDay,
  useWorkoutSchedule,
  useWorkoutSessions,
} from "@/hooks/queries";
import { enqueueWorkoutSubmission } from "@/services/offline/outbox";
import {
  isoToday,
  offlinePackStorageKey,
  type OfflinePackDocument,
} from "@/services/offline/pack";
import { isoWeekday } from "@bashgino/domain";
import { ThemeProvider } from "@/theme";
import type { TrainingPlanDay, WorkoutDayDetail } from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: () => ({ dayId: "day-1" }),
}));

jest.mock("expo-crypto", () => ({
  randomUUID: () => "uuid-fallback-test",
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

// The hub renders the real AppHeader, which needs the whole session store; the
// fallback test only cares about the pack content, so keep the header out.
jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

jest.mock("@/hooks/queries", () => ({
  useWorkoutDay: jest.fn(),
  useTodayWorkout: jest.fn(),
  useWorkoutSchedule: jest.fn(),
  useWorkoutSessions: jest.fn(),
}));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(),
}));

jest.mock("@/services/api/endpoints", () => ({
  completeWorkout: jest.fn(),
  saveWorkoutDraft: jest.fn().mockResolvedValue({}),
  discardWorkoutDraft: jest.fn().mockResolvedValue(undefined),
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

function exercise(id: string, name: string, duration: number | null) {
  return {
    id: `row-${id}`,
    exercise: id,
    exercise_name: name,
    alternative_exercise: null,
    order_index: 1,
    target_sets: 1,
    target_reps: duration ? "0" : "10",
    target_reps_per_set: duration ? null : [10],
    superset_group: null,
    target_duration_seconds: duration,
    target_weight_kg: null,
    previous_actual_weight_kg: null,
    target_rpe: null,
    rest_interval_seconds: 30,
    tempo: null,
    coach_instructions: null,
  };
}

const day = {
  id: "day-1",
  day_number: 1,
  name: "روز پایداری",
  description: null,
  order_index: 1,
  weekday: 0,
  exercises: [
    exercise("ex-1", "Plank", 45),
    exercise("ex-2", "Barbell Bench Press", null),
  ],
} as unknown as TrainingPlanDay;

function pack(): OfflinePackDocument {
  const detail: WorkoutDayDetail = {
    plan: {
      id: "plan-1",
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      schedule_mode: "WEEKLY",
      start_date: "2026-11-01",
      end_date: null,
    },
    day,
    session: null,
  };
  return {
    v: 1,
    orgId: "org-1",
    clientProfileId: "cp-1",
    planId: "plan-1",
    revision: 3,
    fetchedAt: new Date().toISOString(),
    windowDays: 21,
    today: {
      date: isoToday(),
      weekday: 0,
      schedule_mode: "WEEKLY",
      reason: "SCHEDULED",
      plan: {
        id: "plan-1",
        name: "برنامه قدرتی",
        goal: "STRENGTH",
        schedule_mode: "WEEKLY",
        start_date: "2026-11-01",
        end_date: null,
        revision_number: 3,
        days: [],
      },
      day,
      next_date: null,
      next_day: null,
    },
    schedule: {
      from: isoToday(),
      to: isoToday(),
      plan: {
        id: "plan-1",
        name: "برنامه قدرتی",
        goal: "STRENGTH",
        schedule_mode: "WEEKLY",
        start_date: "2026-11-01",
        end_date: null,
        days: [
          {
            id: "day-1",
            name: "روز پایداری",
            day_number: 1,
            weekday: isoWeekday(isoToday()),
            exercise_count: 2,
            set_count: 2,
            estimated_duration_minutes: 2,
          },
        ],
      },
      occurrences: [
        {
          date: isoToday(),
          weekday: isoWeekday(isoToday()),
          is_today: true,
          status: "SCHEDULED",
          day: {
            id: "day-1",
            name: "روز پایداری",
            day_number: 1,
            weekday: isoWeekday(isoToday()),
            exercise_count: 2,
            set_count: 2,
            estimated_duration_minutes: 2,
          },
        },
      ],
    },
    days: { "day-1": detail },
    catalogue: {
      names: { "ex-1": "پلانک", "ex-2": "پرس سینه هالتر" },
      images: {},
    },
  };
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

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  onlineManager.setOnline(false);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });

  const fixture = pack();
  await AsyncStorage.setItem(offlinePackStorageKey(fixture), JSON.stringify(fixture));

  // What TanStack Query hands a screen while the radio is off: no data, no
  // error, no request in flight. The pack is the only possible source.
  jest.mocked(useWorkoutDay).mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useWorkoutDay>);

  jest.mocked(useExerciseCatalogueSlice).mockReturnValue({
    data: { names: {}, images: {} },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useExerciseCatalogueSlice>);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
  onlineManager.setOnline(true);
});

describe("T6 · offline read fallback", () => {
  it("renders the session overview from the pack with no dead end", async () => {
    await render(
      <Providers>
        <WorkoutDayScreen />
      </Providers>,
    );

    expect(await screen.findByText("روز پایداری")).toBeTruthy();
    expect(screen.getByText("پرس سینه هالتر")).toBeTruthy();
    expect(screen.getByText("شروع تمرین")).toBeTruthy();
    expect(screen.getByText("آفلاین")).toBeTruthy();
    expect(screen.getByText(/آخرین همگام‌سازی/)).toBeTruthy();
    expect(screen.queryByText("این جلسه بارگذاری نشد.")).toBeNull();
  });

  it("runs a timed exercise from pack data and shows the artwork placeholder", async () => {
    await render(
      <Providers>
        <SessionScreen />
      </Providers>,
    );

    // The header clock and the exercise countdown are both mm:ss; two renders
    // prove the timed stage came from the pack's duration, not from the API.
    const clocks = await screen.findAllByText(/[۰-۹]{2}:[۰-۹]{2}/);
    expect(clocks.length).toBeGreaterThanOrEqual(2);
    // Names come from the pack catalogue, not the (offline-dead) live query.
    expect(screen.getAllByText("پلانک").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("تصویری برای این حرکت ثبت نشده است").length).toBeGreaterThan(0);
    expect(screen.queryByText("جلسه بارگذاری نشد.")).toBeNull();

    // Mid-session reconnect: the badge flips without remounting the runner.
    await act(async () => {
      onlineManager.setOnline(true);
    });
    expect(await screen.findByText("آنلاین")).toBeTruthy();
  });

  it("does not offer to start a day that is already queued offline", async () => {
    await enqueueWorkoutSubmission({
      orgId: "org-1",
      payload: {
        client_session_uuid: "uuid-queued-day-1",
        plan_day_id: "day-1",
        started_at: "2026-11-26T10:00:00.000Z",
        sets: [{ exercise_id: "ex-1", set_number: 1, actual_reps: 10, is_completed: true }],
      },
    });

    await render(
      <Providers>
        <WorkoutDayScreen />
      </Providers>,
    );

    expect(await screen.findByText("روز پایداری")).toBeTruthy();
    expect(screen.getAllByText("در صف ارسال").length).toBeGreaterThanOrEqual(2);
    expect(screen.queryByText("شروع تمرین")).toBeNull();
  });

  it("renders today and the schedule from the pack on the workout hub", async () => {
    jest.mocked(useTodayWorkout).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useTodayWorkout>);
    jest.mocked(useWorkoutSchedule).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutSchedule>);
    jest.mocked(useWorkoutSessions).mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutSessions>);

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    expect(await screen.findByText("روز پایداری")).toBeTruthy();
    expect(screen.getAllByText("شروع تمرین").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("برنامه تمرینی بارگذاری نشد.")).toBeNull();
    expect(screen.queryByText("برنامه امروز بارگذاری نشد.")).toBeNull();
  });
});
