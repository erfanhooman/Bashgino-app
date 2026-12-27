/**
 * Card #161 (mobile) — the guided player is a view over the live workout draft.
 *
 * The draft (server copy or AsyncStorage backup) decides the opening step: the
 * machine opens at the first incomplete set. Progress is auto-saved with the
 * attempt's sessionId, exit mid-workout warns, and «اتمام تمرین» on the finish
 * state posts the union under the same sessionId (never a fresh per-mount one).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { router, useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SessionScreen from "@/app/session/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay } from "@/hooks/queries";
import {
  completeWorkout,
  discardWorkoutDraft,
  saveWorkoutDraft,
} from "@/services/api/endpoints";
import { isOnlineNow } from "@/services/offline/network";
import { readWorkoutOutbox } from "@/services/offline/outbox";
import { ThemeProvider } from "@/theme";
import type {
  CompleteWorkoutPayload,
  TrainingPlanDay,
  WorkoutDayDetail,
  WorkoutDaySession,
} from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ dayId: "day-1" })),
}));

jest.mock("expo-crypto", () => ({
  randomUUID: () => "uuid-minted-per-mount",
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

jest.mock("@/services/api/endpoints", () => ({
  completeWorkout: jest.fn(),
  saveWorkoutDraft: jest.fn(),
  discardWorkoutDraft: jest.fn(),
}));

jest.mock("@/services/offline/network", () => ({
  isOnlineNow: jest.fn(),
}));

const mockedComplete = jest.mocked(completeWorkout);
const mockedSaveDraft = jest.mocked(saveWorkoutDraft);
const mockedDiscardDraft = jest.mocked(discardWorkoutDraft);
const mockedOnline = jest.mocked(isOnlineNow);
const mockedParams = jest.mocked(useLocalSearchParams);

const exchange = {
  id: "row-1",
  exercise: "ex-1",
  exercise_name: "Barbell Bench Press",
  alternative_exercise: null,
  order_index: 1,
  target_sets: 3,
  target_reps: "10",
  target_reps_per_set: null,
  superset_group: null,
  target_duration_seconds: null,
  target_weight_kg: 40,
  previous_actual_weight_kg: null,
  target_rpe: null,
  rest_interval_seconds: 60,
  tempo: null,
  coach_instructions: null,
};

const day = {
  id: "day-1",
  day_number: 1,
  name: "روز سینه",
  description: null,
  order_index: 1,
  weekday: 0,
  exercises: [exchange],
} as unknown as TrainingPlanDay;

function detailWith(session: WorkoutDaySession | null = null): WorkoutDayDetail {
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

function serverDraft(completedSets: number[]): WorkoutDaySession {
  return {
    id: "session-1",
    client_session_uuid: "sid-carried",
    status: "IN_PROGRESS",
    started_at: "2026-12-17T09:00:00.000Z",
    completed_at: null,
    updated_at: "2026-12-17T09:10:00.000Z",
    duration_minutes: null,
    client_notes: "",
    set_count: 3,
    completed_set_count: completedSets.length,
    sets: [1, 2, 3].map((setNumber) => ({
      id: `set-${setNumber}`,
      exercise: "ex-1",
      set_number: setNumber,
      actual_reps: 10,
      actual_weight_kg: 40,
      actual_rpe: null,
      actual_duration_seconds: null,
      is_completed: completedSets.includes(setNumber),
    })),
  } as unknown as WorkoutDaySession;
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
  mockedOnline.mockReturnValue(true);
  mockedParams.mockReturnValue({ dayId: "day-1" });
  mockedComplete.mockResolvedValue({} as never);
  mockedSaveDraft.mockResolvedValue({} as never);
  mockedDiscardDraft.mockResolvedValue(undefined as never);

  jest.mocked(useWorkoutDay).mockReturnValue({
    data: detailWith(),
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useWorkoutDay>);

  jest.mocked(useExerciseCatalogueSlice).mockReturnValue({
    data: { names: { "ex-1": "پرس سینه هالتر" }, images: {} },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useExerciseCatalogueSlice>);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

const renderScreen = () => render(<Providers><SessionScreen /></Providers>);

describe("card #161 · runner draft seed/resume", () => {
  it("resumes at the next incomplete set from the server draft", async () => {
    jest.mocked(useWorkoutDay).mockReturnValue({
      data: detailWith(serverDraft([1, 2])),
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutDay>);

    await renderScreen();

    expect(await screen.findByText("حرکت ۳ از ۳")).toBeTruthy();
    expect(screen.getByText("ست ۳ از ۳")).toBeTruthy();
    // Seeding is not a confirm — the runner opens in work, not rest.
    expect(screen.queryByText("استراحت")).toBeNull();
  });

  it("resumes from the AsyncStorage backup when the server has no draft", async () => {
    await AsyncStorage.setItem(
      "bashgino_workout_draft:day-1:",
      JSON.stringify({
        sessionId: "sid-local",
        dayId: "day-1",
        date: "",
        status: "in_progress",
        startedAt: "2026-12-17T08:00:00.000Z",
        lastUpdatedAt: "2026-12-17T08:05:00.000Z",
        optionalManualDurationMin: null,
        notes: "",
        sets: [
          {
            exerciseId: "ex-1",
            setIndex: 1,
            weightKg: 42.5,
            reps: 10,
            completed: true,
            completedAt: "2026-12-17T08:04:00.000Z",
          },
        ],
      }),
    );

    await renderScreen();

    expect(await screen.findByText("حرکت ۲ از ۳")).toBeTruthy();
    // The newer local backup is pushed to the API under its own sessionId.
    await waitFor(() => expect(mockedSaveDraft).toHaveBeenCalled());
    expect(mockedSaveDraft.mock.calls[0]?.[1]).toMatchObject({
      client_session_uuid: "sid-local",
      plan_day_id: "day-1",
    });
  });

  it("auto-saves a completed set through the draft writer (same sessionId)", async () => {
    await renderScreen();
    await screen.findByText("حرکت ۱ از ۳");

    await fireEvent.press(screen.getByRole("button", { name: "انجام دادم" }));

    await waitFor(() => expect(mockedSaveDraft).toHaveBeenCalled(), { timeout: 2000 });
    const payload = mockedSaveDraft.mock.calls.at(-1)?.[1];
    expect(payload).toMatchObject({ client_session_uuid: "uuid-minted-per-mount" });
    expect(payload?.sets).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          exercise_id: "ex-1",
          set_number: 1,
          actual_reps: 10,
          actual_weight_kg: 40,
          is_completed: true,
        }),
      ]),
    );
    // The completion endpoint was not called by auto-save.
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  it("X returns to the dated day overview with the draft kept — no exit warning", async () => {
    mockedParams.mockReturnValue({ dayId: "day-1", date: "2026-12-17" });
    await renderScreen();
    await screen.findByText("حرکت ۱ از ۳");

    await fireEvent.press(screen.getByRole("button", { name: "انجام دادم" }));
    // Rest phase: skip it to stay in the player.
    await fireEvent.press(await screen.findByText("رد کردن استراحت"));

    await fireEvent.press(screen.getByRole("button", { name: "بستن و خروج از تمرین" }));

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith("/workout/day-1?date=2026-12-17"),
    );
    // The warning belongs to the overview's back-to-«تمرین‌های من» only.
    expect(screen.queryByText("تمرین هنوز تمام نشده است")).toBeNull();
    expect(mockedDiscardDraft).not.toHaveBeenCalled();
    await waitFor(() => expect(mockedSaveDraft).toHaveBeenCalled());
    expect(router.replace).not.toHaveBeenCalledWith("/workout");
  });

  it("X with zero completed sets goes to the overview and keeps the attempt pending", async () => {
    mockedParams.mockReturnValue({ dayId: "day-1", date: "2026-12-17" });
    await renderScreen();
    await screen.findByText("حرکت ۱ از ۳");

    await fireEvent.press(screen.getByRole("button", { name: "بستن و خروج از تمرین" }));

    await waitFor(() =>
      expect(router.replace).toHaveBeenCalledWith("/workout/day-1?date=2026-12-17"),
    );
    expect(screen.queryByText("تمرین هنوز تمام نشده است")).toBeNull();
    expect(mockedDiscardDraft).not.toHaveBeenCalled();
  });

  it("submits the union under the draft sessionId on اتمام تمرین", async () => {
    jest.mocked(useWorkoutDay).mockReturnValue({
      data: detailWith(serverDraft([1, 2])),
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutDay>);

    await renderScreen();
    await screen.findByText("حرکت ۳ از ۳");

    await fireEvent.press(screen.getByRole("button", { name: "انجام دادم" }));
    await screen.findByText("پایان جلسه");
    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));

    await waitFor(() => expect(mockedComplete).toHaveBeenCalledTimes(1));
    const payload = mockedComplete.mock.calls[0]?.[1] as CompleteWorkoutPayload;
    expect(payload).toMatchObject({ client_session_uuid: "sid-carried" });
    const sets = payload.sets;
    expect(sets).toHaveLength(3);
    expect(sets.map((row) => row.set_number)).toEqual([1, 2, 3]);
    expect(sets.every((row) => row.is_completed === true)).toBe(true);
    expect(sets[0]).toMatchObject({ actual_reps: 10, actual_weight_kg: 40 });
    expect(payload.client_session_uuid).not.toBe("uuid-minted-per-mount");
  });

  it("buffers an offline finish under the draft sessionId", async () => {
    mockedOnline.mockReturnValue(false);
    jest.mocked(useWorkoutDay).mockReturnValue({
      data: detailWith(serverDraft([1, 2, 3])),
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutDay>);

    await renderScreen();
    expect(await screen.findByText("تمام ست‌های جلسه ثبت شد")).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));

    await waitFor(async () => {
      const [entry] = await readWorkoutOutbox();
      expect(entry?.clientSessionUuid).toBe("sid-carried");
      expect(entry?.payload.sets).toHaveLength(3);
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });
});
