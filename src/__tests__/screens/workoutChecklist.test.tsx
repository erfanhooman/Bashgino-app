/**
 * Card #161 (mobile) — the overview checklist as the execution state machine.
 *
 * pending (0 sets, no draft) → in_progress (first completed set saves a draft
 * and flips the CTA to «ادامه تمرین» + «اتمام تمرین») → completed only through
 * «اتمام تمرین». Exiting mid-workout warns; zero completed sets exits silently.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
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
const mockedReplace = jest.mocked(router.replace);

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

describe("card #161 · overview state machine", () => {
  it("pending: shows شروع تمرین, a disabled اتمام تمرین, and starts the player", async () => {
    await renderScreen();
    await screen.findByText("روز سینه");

    expect(await screen.findByText("در انتظار")).toBeTruthy();
    expect(screen.getByText("۰ از ۳ ست")).toBeTruthy();

    // The CTA matrix: primary start, secondary finish disabled.
    const finish = screen.getByRole("button", { name: "اتمام تمرین" });
    expect(finish).toBeDisabled();

    await fireEvent.press(screen.getByRole("button", { name: "شروع تمرین" }));
    expect(mockedPush).toHaveBeenCalledTimes(1);
    expect(mockedPush.mock.calls[0]?.[0]).toContain("/session/day-1?");
  });

  it("marks the attempt in_progress on the first set and writes the draft backup", async () => {
    await renderScreen();
    await screen.findByText("روز سینه");

    // Complete set 1 of the bench press row.
    const set1 = await screen.findByLabelText("ست 1 پرس سینه هالتر — انجام نشد");
    await fireEvent.press(set1);

    expect(screen.getByLabelText("ست 1 پرس سینه هالتر — انجام شد")).toBeTruthy();
    expect(screen.getByText("۱ از ۳ ست")).toBeTruthy();
    expect(screen.getByText("در جریان · ذخیره خودکار")).toBeTruthy();
    // CTA flips: continue + finish are both offered.
    expect(screen.getByRole("button", { name: "ادامه تمرین" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "اتمام تمرین" })).toBeTruthy();

    // The instant localStorage-equivalent backup holds the completed set.
    await waitFor(async () => {
      const raw = await AsyncStorage.getItem("bashgino_workout_draft:day-1:");
      expect(raw).toBeTruthy();
      const draft = JSON.parse(raw as string);
      expect(draft.status).toBe("in_progress");
      expect(draft.sets).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            exerciseId: "ex-1",
            setIndex: 1,
            completed: true,
          }),
        ]),
      );
    });
  });

  it("warns before leaving an in-progress workout and keeps the draft on confirm", async () => {
    await renderScreen();
    await screen.findByText("روز سینه");

    await fireEvent.press(await screen.findByLabelText("ست 1 پرس سینه هالتر — انجام نشد"));
    await fireEvent.press(screen.getByLabelText("بازگشت به تمرین‌های من"));

    expect(await screen.findByText("تمرین هنوز تمام نشده است")).toBeTruthy();
    expect(
      screen.getByText(
        "پیشرفت شما (۱ از ۳ ست) به‌صورت خودکار به‌عنوان «در جریان» ذخیره می‌شود تا بعداً ادامه دهید.",
      ),
    ).toBeTruthy();

    // Continue stays here.
    await fireEvent.press(screen.getAllByText("ادامه تمرین").at(-1) as never);
    expect(mockedReplace).not.toHaveBeenCalled();

    // Exit confirms and lands on the hub.
    await fireEvent.press(screen.getByLabelText("بازگشت به تمرین‌های من"));
    await fireEvent.press(await screen.findByText("خروج و ذخیره موقت"));
    await waitFor(() => expect(mockedReplace).toHaveBeenCalledWith("/workout"));
  });

  it("exits immediately with zero completed sets and no warning", async () => {
    await renderScreen();
    await screen.findByText("روز سینه");

    await fireEvent.press(screen.getByLabelText("بازگشت به تمرین‌های من"));
    expect(screen.queryByText("تمرین هنوز تمام نشده است")).toBeNull();
    await waitFor(() => expect(mockedReplace).toHaveBeenCalledWith("/workout"));
  });

  it("asks before finishing with unchecked sets", async () => {
    await renderScreen();
    await screen.findByText("روز سینه");

    await fireEvent.press(await screen.findByLabelText("ست 1 پرس سینه هالتر — انجام نشد"));
    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));

    expect(
      await screen.findByText(
        "۲ ست هنوز علامت نخورده است. آیا مطمئنید می‌خواهید تمرین را تمام کنید؟",
      ),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText("انصراف"));
    expect(screen.queryByText("بله، اتمام تمرین")).toBeNull();
  });

  it("locks a completed session and hides the toggles", async () => {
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
        completed_set_count: 3,
        exercise_count: 2,
        duration_seconds: 2400,
        total_volume_kg: 400,
        sets: [
          { exercise: "ex-1", set_number: 1, is_completed: true },
          { exercise: "ex-1", set_number: 2, is_completed: true },
          { exercise: "ex-2", set_number: 1, is_completed: true },
        ],
      } as unknown as WorkoutDayDetail["session"]),
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutDay>);

    await renderScreen();
    await screen.findByText("روز سینه");

    expect(await screen.findByText("تکمیل‌شده")).toBeTruthy();
    expect(screen.getByText("تمرین تکمیل‌شده است")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "شروع تمرین" })).toBeNull();
    expect(screen.queryByText("در جریان · ذخیره خودکار")).toBeNull();
  });

  it("seeds a completed session's performed sets and actuals into the report (card #164)", async () => {
    jest.mocked(useWorkoutDay).mockReturnValue({
      data: detailWith({
        id: "session-report",
        client_profile: "cp-1",
        plan_day_id: "day-1",
        plan_day_name: "روز سینه",
        plan_name: "برنامه قدرتی",
        started_at: "2026-12-17T10:00:00.000Z",
        completed_at: "2026-12-17T10:45:00.000Z",
        updated_at: null,
        status: "COMPLETED",
        client_notes: "عالی بود",
        set_count: 3,
        completed_set_count: 2,
        exercise_count: 2,
        duration_minutes: 45,
        duration_seconds: 2700,
        total_volume_kg: 765,
        sets: [
          {
            id: "set-1",
            exercise: "ex-1",
            exercise_name_snapshot: "پرس سینه هالتر",
            set_number: 1,
            actual_reps: 10,
            actual_weight_kg: 42.5,
            actual_rpe: null,
            actual_duration_seconds: null,
            is_completed: true,
          },
          {
            id: "set-2",
            exercise: "ex-1",
            exercise_name_snapshot: "پرس سینه هالتر",
            set_number: 2,
            actual_reps: 8,
            actual_weight_kg: 42.5,
            actual_rpe: null,
            actual_duration_seconds: null,
            is_completed: true,
          },
          {
            id: "set-3",
            exercise: "ex-2",
            exercise_name_snapshot: "فلای سیم‌کش",
            set_number: 1,
            actual_reps: null,
            actual_weight_kg: null,
            actual_rpe: null,
            actual_duration_seconds: null,
            is_completed: false,
          },
        ],
      } as unknown as WorkoutDayDetail["session"]),
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutDay>);

    await renderScreen();
    await screen.findByText("روز سینه");

    // The finished overview reports what actually happened — never «۰ از ۳ ست».
    expect(await screen.findByText("۲ از ۳ ست")).toBeTruthy();
    expect(screen.getByText("۱ از ۲ حرکت")).toBeTruthy();
    expect(screen.getByText("آنچه در این جلسه انجام شد")).toBeTruthy();

    // Per-set actuals: weight × reps for done sets, «انجام نشد» for the skipped one.
    expect(screen.getByText("۴۲٫۵ کیلو × ۱۰")).toBeTruthy();
    expect(screen.getByText("۴۲٫۵ کیلو × ۸")).toBeTruthy();
    expect(screen.getByText("انجام نشد")).toBeTruthy();
    expect(screen.getByText("انجام‌شده: ۲ از ۲ ست")).toBeTruthy();
    expect(screen.getByText("انجام‌شده: ۰ از ۱ ست")).toBeTruthy();
    expect(screen.getByText("حجم: ۷۶۵ کیلو")).toBeTruthy();

    // Recorded notes appear in the (disabled) field.
    expect(screen.getByDisplayValue("عالی بود")).toBeTruthy();
  });
});
