/**
 * T7 — the submit guard (Option B).
 *
 * Offline is not success: the exact card sentence is shown as an error, the
 * payload is queued under one UUID, and the success copy never appears. When the
 * connection returns, the queue posts once and a second flush is a no-op. A
 * 4xx is a real server answer and is surfaced as such instead of being hidden in
 * the outbox.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, act } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SessionScreen from "@/app/session/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay } from "@/hooks/queries";
import { useSessionMachine } from "@/hooks/useSessionMachine";
import { ApiError } from "@/services/api/client";
import { completeWorkout } from "@/services/api/endpoints";
import {
  OFFLINE_SAVE_MESSAGE_EN,
  OFFLINE_SAVE_MESSAGE_FA,
} from "@/services/offline/copy";
import { isOnlineNow } from "@/services/offline/network";
import {
  countWorkoutOutbox,
  flushWorkoutOutbox,
  readWorkoutOutbox,
} from "@/services/offline/outbox";
import { ThemeProvider } from "@/theme";
import type { TrainingPlanDay, WorkoutDayDetail } from "@bashgino/types";

jest.mock("expo-router", () => {
  const router = { back: jest.fn(), push: jest.fn(), replace: jest.fn() };
  return {
    router,
    useLocalSearchParams: () => ({ dayId: "day-1" }),
  };
});

jest.mock("expo-crypto", () => ({
  randomUUID: () => "uuid-guard-1",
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

jest.mock("@/hooks/useSessionMachine", () => ({
  useSessionMachine: jest.fn(),
}));

jest.mock("@/services/api/endpoints", () => ({
  completeWorkout: jest.fn(),
}));

jest.mock("@/services/offline/network", () => ({
  isOnlineNow: jest.fn(),
}));

const mockedComplete = jest.mocked(completeWorkout);
const mockedOnline = jest.mocked(isOnlineNow);

const day = {
  id: "day-1",
  day_number: 1,
  name: "روز سینه",
  description: null,
  order_index: 1,
  weekday: 0,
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
      reps: { "0:1": 10 },
      weights: { "0:1": 42.5 },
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

async function pressFinish() {
  await render(
    <Providers>
      <SessionScreen />
    </Providers>,
  );
  await fireEvent.press(await screen.findByRole("button", { name: "اتمام تمرین" }));
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** One Text holding both exact sentences — the snackbar, not the split card. */
const OFFLINE_TOAST_RE = new RegExp(
  `${escapeRegExp(OFFLINE_SAVE_MESSAGE_FA)}\\s+${escapeRegExp(OFFLINE_SAVE_MESSAGE_EN)}`,
);

async function expectOfflineToast() {
  await waitFor(() => {
    expect(screen.getAllByText(OFFLINE_TOAST_RE).length).toBeGreaterThanOrEqual(1);
  });
}

describe("T7 · offline submit guard", () => {
  it("buffers the exact payload, shows the exact bilingual string, never success", async () => {
    mockedOnline.mockReturnValue(false);
    onlineManager.setOnline(false);

    await pressFinish();

    await waitFor(async () => {
      expect(await countWorkoutOutbox()).toBe(1);
    });

    expect(mockedComplete).not.toHaveBeenCalled();
    const [entry] = await readWorkoutOutbox();
    expect(entry?.clientSessionUuid).toBe("uuid-guard-1");
    expect(entry?.orgId).toBe("org-1");
    expect(entry?.payload.client_session_uuid).toBe("uuid-guard-1");
    expect(entry?.payload.sets[0]?.actual_weight_kg).toBe(42.5);

    // The card's sentence, byte-for-byte, Persian and English, in the toast.
    await expectOfflineToast();
    expect(screen.queryByText("جلسه ثبت شد. کارتونی عالی بود!")).toBeNull();
    expect(screen.getAllByText("در صف ارسال").length).toBeGreaterThanOrEqual(1);

    // The queue drains once online; a second flush is the same-UUID no-op.
    await act(async () => {
      onlineManager.setOnline(true);
    });
    mockedComplete.mockResolvedValue({} as never);
    const first = await flushWorkoutOutbox();
    const second = await flushWorkoutOutbox();
    expect(first).toEqual({ synced: 1, pending: 0, offline: false });
    expect(second).toEqual({ synced: 0, pending: 0, offline: false });
    expect(mockedComplete).toHaveBeenCalledTimes(1);
    expect(mockedComplete).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ client_session_uuid: "uuid-guard-1" }),
    );
  });

  it("buffers when a nominally online POST dies in transport", async () => {
    mockedOnline.mockReturnValue(true);
    onlineManager.setOnline(true);
    mockedComplete.mockRejectedValue(new ApiError("network", 0, "NETWORK_ERROR"));

    await pressFinish();

    await waitFor(async () => {
      expect(await countWorkoutOutbox()).toBe(1);
    });
    await expectOfflineToast();
    expect(screen.queryByText("جلسه ثبت شد. کارتونی عالی بود!")).toBeNull();
  });

  it("surfaces a real 4xx instead of hiding it in the outbox", async () => {
    mockedOnline.mockReturnValue(true);
    onlineManager.setOnline(true);
    mockedComplete.mockRejectedValue(new ApiError("جلسه معتبر نیست.", 400));

    await pressFinish();

    expect(await screen.findByText("جلسه معتبر نیست.")).toBeTruthy();
    expect(await countWorkoutOutbox()).toBe(0);
    expect(screen.queryByText(OFFLINE_SAVE_MESSAGE_FA, { exact: false })).toBeNull();
  });
});
