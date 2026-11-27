/**
 * Card #51 (mobile) — the finish card's manual duration.
 *
 * The trainee can type a length on the finish card; it must reach
 * `complete/` as `duration_minutes`, and an empty field must send nothing at
 * all (the server derives from the timestamps). `0` is a 400 on the API, so the
 * screen blocks it instead of trusting the server to reject it. Offline, the
 * same value has to survive the outbox sanitizer (covered end-to-end here and
 * by the round-trip test in services/offlineOutbox.test.ts).
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SessionScreen from "@/app/session/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay } from "@/hooks/queries";
import { useSessionMachine } from "@/hooks/useSessionMachine";
import { ApiError } from "@/services/api/client";
import { completeWorkout } from "@/services/api/endpoints";
import { isOnlineNow } from "@/services/offline/network";
import { readWorkoutOutbox } from "@/services/offline/outbox";
import { ThemeProvider } from "@/theme";
import type { CompleteWorkoutPayload, TrainingPlanDay, WorkoutDayDetail } from "@bashgino/types";

jest.mock("expo-router", () => {
  const router = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
  return { router, useLocalSearchParams: () => ({ dayId: "day-1" }) };
});

jest.mock("expo-crypto", () => ({ randomUUID: () => "uuid-duration-1" }));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/queries", () => ({
  useWorkoutDay: jest.fn(),
  useTodayWorkout: jest.fn(),
  useWorkoutSchedule: jest.fn(),
}));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(),
}));

jest.mock("@/hooks/useSessionMachine", () => ({ useSessionMachine: jest.fn() }));

jest.mock("@/services/api/endpoints", () => ({ completeWorkout: jest.fn() }));

jest.mock("@/services/offline/network", () => ({ isOnlineNow: jest.fn() }));

const mockedComplete = jest.mocked(completeWorkout);
const mockedOnline = jest.mocked(isOnlineNow);

const day = {
  id: "day-1",
  day_number: 1,
  name: "روز سینه",
  description: null,
  order_index: 1,
  weekday: 0,
  scheduled_date: null,
  exercises: [
    {
      id: "row-1",
      exercise: "ex-1",
      exercise_name: "Barbell Bench Press",
      alternative_exercise: null,
      order_index: 1,
      target_sets: 1,
      target_reps: "10",
      target_reps_per_set: [10],
      superset_group: null,
      target_duration_seconds: null,
      target_weight_kg: 40,
      previous_actual_weight_kg: null,
      target_rpe: null,
      rest_interval_seconds: 60,
      tempo: null,
      coach_instructions: null,
    },
  ],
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

function finishedMachine() {
  const step = { exerciseIndex: 0, setNumber: 1 };
  return {
    state: {
      steps: [step],
      stepIndex: 0,
      phase: "finish",
      completed: { "0:1": true },
      reps: {},
      weights: {},
      restRemaining: 0,
      restTotal: 0,
      workRemaining: 0,
      running: false,
      restSkipped: false,
      startedAt: "2026-11-26T10:00:00.000Z",
    },
    exercises: [],
    currentStep: step,
    currentExercise: null,
    nextStep: null,
    nextExercise: null,
    isTimed: false,
    currentReps: 10,
    currentWeight: 40,
    completedCount: 1,
    progress: 100,
    // Ten minutes on the stopwatch: the field's "auto" hint reads ۱۰.
    elapsedSeconds: 600,
    isCurrentCompleted: true,
    log: [
      {
        exercise_id: "ex-1",
        set_number: 1,
        actual_reps: 10,
        actual_weight_kg: 42.5,
        actual_duration_seconds: null,
        is_completed: true,
      },
    ],
    confirm: jest.fn(),
    skipSet: jest.fn(),
    previous: jest.fn(),
    skipRest: jest.fn(),
    addRest: jest.fn(),
    adjustReps: jest.fn(),
    adjustWeight: jest.fn(),
    setWeight: jest.fn(),
    toggleTimer: jest.fn(),
    resetTimer: jest.fn(),
    finish: jest.fn(),
    jumpToStep: jest.fn(),
    jumpToExercise: jest.fn(),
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
  onlineManager.setOnline(true);
  mockedOnline.mockReturnValue(true);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });

  jest.mocked(useWorkoutDay).mockReturnValue({
    data: detail,
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useWorkoutDay>);
  jest.mocked(useSessionMachine).mockReturnValue(
    finishedMachine() as unknown as ReturnType<typeof useSessionMachine>,
  );
  jest.mocked(useExerciseCatalogueSlice).mockReturnValue({
    data: { names: { "ex-1": "پرس سینه هالتر" }, images: {} },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useExerciseCatalogueSlice>);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
  onlineManager.setOnline(true);
});

async function renderFinish() {
  await render(
    <Providers>
      <SessionScreen />
    </Providers>,
  );
  return screen.findByTestId("duration-minutes-input");
}

function lastPayload(): CompleteWorkoutPayload {
  const call = mockedComplete.mock.calls.at(-1);
  if (!call) throw new Error("completeWorkout was not called");
  return call[1];
}

describe("card #51 · finish card duration", () => {
  it("shows an auto hint and sends nothing when the field is left empty", async () => {
    mockedComplete.mockResolvedValue({} as never);
    const input = await renderFinish();

    // Empty = derive: the hint quotes what the stopwatch would produce.
    expect(screen.getByText(/خودکار: حدود ۱۰ دقیقه/)).toBeTruthy();

    await fireEvent.press(screen.getByText("ثبت و پایان"));

    await waitFor(() => expect(mockedComplete).toHaveBeenCalledTimes(1));
    const payload = lastPayload();
    expect(payload).not.toHaveProperty("duration_minutes");
    expect(input.props.value).toBe("");
  });

  it("posts the typed minutes as duration_minutes", async () => {
    mockedComplete.mockResolvedValue({} as never);
    const input = await renderFinish();

    await fireEvent.changeText(input, "۴۵");
    await fireEvent.press(screen.getByText("ثبت و پایان"));

    await waitFor(() => expect(mockedComplete).toHaveBeenCalledTimes(1));
    expect(lastPayload().duration_minutes).toBe(45);
  });

  it("blocks a 0 (a 400 on the API) and never sends it", async () => {
    const input = await renderFinish();

    await fireEvent.changeText(input, "0");

    expect(await screen.findByText(/مدت باید بین ۱ تا ۱۴۴۰ دقیقه باشد/)).toBeTruthy();
    await fireEvent.press(screen.getByText("ثبت و پایان"));
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  it("stocks the offline outbox with the typed duration", async () => {
    mockedOnline.mockReturnValue(false);
    onlineManager.setOnline(false);
    const input = await renderFinish();

    await fireEvent.changeText(input, "40");
    await fireEvent.press(screen.getByText("ثبت و پایان"));

    await waitFor(async () => {
      const [entry] = await readWorkoutOutbox();
      expect(entry?.payload.duration_minutes).toBe(40);
    });
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  it("keeps a server-side INVALID_FIELD in fa instead of the API's English body", async () => {
    mockedComplete.mockRejectedValue(
      new ApiError(
        "The workout duration must be a whole number of minutes between 1 and 1440, or null.",
        400,
        "INVALID_FIELD",
      ),
    );
    const input = await renderFinish();

    await fireEvent.changeText(input, "45");
    await fireEvent.press(screen.getByText("ثبت و پایان"));

    expect(await screen.findByText("مدت باید بین ۱ تا ۱۴۴۰ دقیقه باشد.")).toBeTruthy();
    expect(screen.queryByText(/The workout duration must be/)).toBeNull();
  });
});
