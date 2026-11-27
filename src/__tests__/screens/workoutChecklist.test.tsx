/**
 * Card #47 (mobile) — the overview checklist.
 *
 * The row switch is the pre-submit truth: a tap expands to every set of that
 * exercise, the URL's carried union is seeded back into the switches (partial
 * rows stay unchecked but keep their sets), and a logged day stays read-only
 * with per-exercise progress instead of toggles.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import WorkoutDayScreen from "@/app/workout/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay } from "@/hooks/queries";
import { ThemeProvider } from "@/theme";
import type { TrainingPlanDay, WorkoutDayDetail } from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ dayId: "day-1" })),
}));

jest.mock("expo-crypto", () => ({
  randomUUID: () => "uuid-checklist",
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/queries", () => ({
  useWorkoutDay: jest.fn(),
  useTodayWorkout: jest.fn(),
  useWorkoutSchedule: jest.fn(),
}));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(),
}));

const mockedParams = jest.mocked(useLocalSearchParams);
const mockedPush = jest.mocked(router.push);

function row(
  id: string,
  exerciseId: string,
  name: string,
  order: number,
  sets: number,
) {
  return {
    id,
    exercise: exerciseId,
    exercise_name: name,
    alternative_exercise: null,
    order_index: order,
    target_sets: sets,
    target_reps: "10",
    target_reps_per_set: null,
    superset_group: null,
    target_duration_seconds: null,
    target_weight_kg: null,
    previous_actual_weight_kg: null,
    target_rpe: null,
    rest_interval_seconds: 60,
    tempo: null,
    coach_instructions: null,
  };
}

const day = {
  id: "day-1",
  day_number: 1,
  name: "روز سینه",
  description: null,
  order_index: 1,
  weekday: 0,
  scheduled_date: null,
  exercises: [
    row("row-1", "ex-1", "Barbell Bench Press", 1, 2),
    row("row-2", "ex-2", "Cable Fly", 2, 1),
  ],
} as unknown as TrainingPlanDay;

function detailWith(session: WorkoutDayDetail["session"] = null): WorkoutDayDetail {
  return {
    plan: {
      id: "plan-1",
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      schedule_mode: "WEEKLY",
      start_date: "2026-11-01",
      end_date: null,
    },
    day,
    session,
  };
}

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

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  mockedParams.mockReturnValue({ dayId: "day-1" });

  jest.mocked(useWorkoutDay).mockReturnValue({
    data: detailWith(),
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useWorkoutDay>);

  jest.mocked(useExerciseCatalogueSlice).mockReturnValue({
    data: { names: { "ex-1": "پرس سینه هالتر", "ex-2": "فلای سیم‌کش" }, images: {} },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useExerciseCatalogueSlice>);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

const renderScreen = () => render(<Providers><WorkoutDayScreen /></Providers>);

describe("card #47 · overview checklist", () => {
  it("expands a tick into every set and carries it to the runner", async () => {
    await renderScreen();
    await screen.findByText("روز سینه");

    // One switch per exercise, unchecked to start.
    const bench = await screen.findByLabelText("پرس سینه هالتر: انجام نشد");
    expect(screen.getByLabelText("فلای سیم‌کش: انجام نشد")).toBeTruthy();
    expect(screen.getByText("۰ از ۲")).toBeTruthy();

    await fireEvent.press(bench);

    expect(screen.getByLabelText("پرس سینه هالتر: انجام شد")).toBeTruthy();
    expect(screen.getByText("۱ از ۲")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "شروع جلسه" }));

    expect(mockedPush).toHaveBeenCalledTimes(1);
    const target = mockedPush.mock.calls[0]?.[0] as string;
    expect(target).toContain("/session/day-1?");
    expect(target).toContain(`done=${encodeURIComponent("0:1,0:2")}`);
    expect(target).toContain("start=auto");
    expect(target).toContain("sid=uuid-checklist");
    // The untouched exercise contributes nothing.
    expect(target).not.toContain(encodeURIComponent("1:1"));
  });

  it("seeds a fully carried row as checked and keeps the carried sid", async () => {
    mockedParams.mockReturnValue({
      dayId: "day-1",
      done: "0:1,0:2",
      sid: "sid-carried",
    });

    await renderScreen();
    await screen.findByText("روز سینه");

    expect(await screen.findByLabelText("پرس سینه هالتر: انجام شد")).toBeTruthy();
    expect(screen.getByLabelText("فلای سیم‌کش: انجام نشد")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "شروع جلسه" }));

    const target = mockedPush.mock.calls[0]?.[0] as string;
    expect(target).toContain(`done=${encodeURIComponent("0:1,0:2")}`);
    expect(target).toContain("sid=sid-carried");
    expect(target).not.toContain("uuid-checklist");
  });

  it("keeps a partial carry unchecked without dropping its confirmed set", async () => {
    mockedParams.mockReturnValue({ dayId: "day-1", done: "0:1" });

    await renderScreen();
    await screen.findByText("روز سینه");

    // 1 of 2 sets is not a done exercise, so the switch stays off…
    expect(await screen.findByLabelText("پرس سینه هالتر: انجام نشد")).toBeTruthy();
    expect(screen.getByText("۰ از ۲")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "شروع جلسه" }));

    // …but the confirmed set survives the round-trip.
    const target = mockedPush.mock.calls[0]?.[0] as string;
    expect(target).toContain(`done=${encodeURIComponent("0:1")}`);
    expect(target).not.toContain(encodeURIComponent("0:2"));
  });

  it("shows the logged per-exercise progress and stays locked after a session", async () => {
    jest.mocked(useWorkoutDay).mockReturnValue({
      data: detailWith({
        id: "session-1",
        client_profile: "cp-1",
        plan_day_id: "day-1",
        plan_day_name: "روز سینه",
        plan_name: "برنامه قدرتی",
        started_at: "2026-11-26T10:00:00.000Z",
        completed_at: "2026-11-26T10:40:00.000Z",
        status: "COMPLETED",
        client_notes: null,
        set_count: 3,
        completed_set_count: 1,
        exercise_count: 2,
        duration_seconds: 2400,
        total_volume_kg: 400,
        sets: [
          { exercise: "ex-1", set_number: 1, is_completed: true },
          { exercise: "ex-1", set_number: 2, is_completed: false },
          { exercise: "ex-2", set_number: 1, is_completed: false },
        ],
      } as unknown as WorkoutDayDetail["session"]),
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutDay>);

    await renderScreen();
    await screen.findByText("روز سینه");

    expect(await screen.findByText("وضعیت ثبت‌شده این جلسه")).toBeTruthy();
    expect(screen.getByText("۱/۲")).toBeTruthy();
    expect(screen.getAllByText("انجام نشد").length).toBeGreaterThanOrEqual(1);
    // No editable switches once the server owns the session.
    expect(screen.queryByRole("switch")).toBeNull();

    const locked = screen.getByRole("button", { name: "تمرین ثبت شده است" });
    expect(locked).toBeDisabled();
  });
});
