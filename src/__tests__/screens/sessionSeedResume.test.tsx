/**
 * Card #47 (mobile) — the runner accepts a carried checklist attempt.
 *
 * Screen-level proof, real machine (not the mocked hook): the URL seed decides
 * the opening step, exit writes the same union + sid back to the overview, and
 * submit/offline-buffer use the carried sid instead of minting a per-mount one.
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
import { completeWorkout } from "@/services/api/endpoints";
import { isOnlineNow } from "@/services/offline/network";
import { readWorkoutOutbox } from "@/services/offline/outbox";
import { ThemeProvider } from "@/theme";
import type { CompleteWorkoutPayload, TrainingPlanDay, WorkoutDayDetail } from "@bashgino/types";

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
}));

jest.mock("@/services/offline/network", () => ({
  isOnlineNow: jest.fn(),
}));

const mockedComplete = jest.mocked(completeWorkout);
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
  scheduled_date: null,
  exercises: [exchange],
} as unknown as TrainingPlanDay;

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

  jest.mocked(useWorkoutDay).mockReturnValue({
    data: detail,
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

describe("card #47 · runner seed/resume", () => {
  it("opens at the first incomplete step carried by done", async () => {
    mockedParams.mockReturnValue({
      dayId: "day-1",
      done: "0:1,0:2",
      start: "auto",
      sid: "sid-carried",
    });

    await renderScreen();

    expect(await screen.findByText("حرکت ۳ از ۳")).toBeTruthy();
    expect(screen.getByText("ست ۳ از ۳")).toBeTruthy();
    // Seeding is not a confirm — the runner opens in work, not rest.
    expect(screen.queryByText("استراحت")).toBeNull();
  });

  it("lets an explicit start-at-exercise win over the resume point", async () => {
    mockedParams.mockReturnValue({
      dayId: "day-1",
      done: "0:1",
      start: "ex:0",
      sid: "sid-carried",
    });

    await renderScreen();

    // Auto would have opened set 2; ex:0 wins and opens set 1.
    expect(await screen.findByText("حرکت ۱ از ۳")).toBeTruthy();
    expect(screen.getByText("ست ۱ از ۳")).toBeTruthy();
  });

  it("writes the confirmed union and the carried sid back to the checklist", async () => {
    mockedParams.mockReturnValue({
      dayId: "day-1",
      done: "0:1",
      start: "auto",
      sid: "sid-carried",
    });

    await renderScreen();
    await screen.findByText("حرکت ۲ از ۳");

    await fireEvent.press(screen.getByRole("button", { name: "انجام دادم" }));
    await fireEvent.press(screen.getByRole("button", { name: "بستن جلسه" }));

    // The copy is a checkpoint, not a delete.
    expect(
      await screen.findByText(
        "ست‌های تأییدشده برای این جلسه در فهرست حفظ می‌شوند؛ ثبت نهایی هنوز انجام نشده است.",
      ),
    ).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "خروج به فهرست" }));

    await waitFor(() => {
      expect(router.replace).toHaveBeenCalledWith(
        expect.stringContaining(
          `done=${encodeURIComponent("0:1,0:2")}`,
        ) as never,
      );
    });
    const target = jest.mocked(router.replace).mock.calls.at(-1)?.[0] as string;
    expect(target).toContain("/workout/day-1?");
    expect(target).toContain("sid=sid-carried");
    // The mount never minted a different attempt id.
    expect(target).not.toContain("uuid-minted-per-mount");
  });

  it("submits the union with the carried sid, not a fresh UUID", async () => {
    mockedComplete.mockResolvedValue({} as never);
    mockedParams.mockReturnValue({
      dayId: "day-1",
      done: "0:1,0:2",
      start: "auto",
      sid: "sid-carried",
    });

    await renderScreen();
    await screen.findByText("حرکت ۳ از ۳");

    await fireEvent.press(screen.getByRole("button", { name: "انجام دادم" }));
    await fireEvent.press(await screen.findByText("ثبت و پایان"));

    await waitFor(() => {
      expect(mockedComplete).toHaveBeenCalledTimes(1);
    });
    const payload = mockedComplete.mock.calls[0]?.[1] as CompleteWorkoutPayload;
    expect(payload).toMatchObject({ client_session_uuid: "sid-carried" });
    const sets = payload.sets;
    expect(sets).toHaveLength(3);
    expect(sets.map((row) => row.set_number)).toEqual([1, 2, 3]);
    expect(sets.map((row) => row.exercise_id)).toEqual(["ex-1", "ex-1", "ex-1"]);
    expect(sets.every((row) => row.is_completed === true)).toBe(true);
    expect(sets[0]).toMatchObject({ actual_reps: 10, actual_weight_kg: 40 });
    expect(payload.client_session_uuid).not.toBe("uuid-minted-per-mount");
  });

  it("buffers an all-carried attempt under the carried sid", async () => {
    mockedOnline.mockReturnValue(false);
    mockedParams.mockReturnValue({
      dayId: "day-1",
      done: "0:1,0:2,0:3",
      start: "auto",
      sid: "sid-carried",
    });

    await renderScreen();

    // A fully carried attempt opens the finish screen (web parity).
    expect(await screen.findByText("جلسه تمام شد")).toBeTruthy();
    await fireEvent.press(await screen.findByText("ثبت و پایان"));

    await waitFor(async () => {
      const [entry] = await readWorkoutOutbox();
      expect(entry?.clientSessionUuid).toBe("sid-carried");
      expect(entry?.payload.sets).toHaveLength(3);
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });
});
