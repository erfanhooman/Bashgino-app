/**
 * Card #51 / #161 (mobile) — the optional manual duration on the overview.
 *
 * The trainee can type a length on the day overview; it rides the draft and
 * reaches `complete/` as `duration_minutes`. Empty sends nothing at all (the
 * server derives from timestamps). `0` is a 400 on the API, so the screen
 * blocks it. Offline, the same value survives the outbox sanitizer.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import WorkoutDayScreen from "@/app/workout/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay } from "@/hooks/queries";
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

jest.mock("@/services/api/endpoints", () => ({
  completeWorkout: jest.fn(),
  saveWorkoutDraft: jest.fn(),
  discardWorkoutDraft: jest.fn(),
}));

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

/** A live draft whose single set is already completed (all sets done). */
async function seedCompletedDraft() {
  await AsyncStorage.setItem(
    "bashgino_workout_draft:day-1:",
    JSON.stringify({
      sessionId: "sid-duration",
      dayId: "day-1",
      date: "",
      status: "in_progress",
      startedAt: "2026-12-17T09:00:00.000Z",
      lastUpdatedAt: "2026-12-17T09:10:00.000Z",
      optionalManualDurationMin: null,
      notes: "",
      sets: [
        {
          exerciseId: "ex-1",
          setIndex: 1,
          weightKg: 40,
          reps: 10,
          completed: true,
          completedAt: "2026-12-17T09:05:00.000Z",
        },
      ],
    }),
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

async function renderOverview() {
  await render(
    <Providers>
      <WorkoutDayScreen />
    </Providers>,
  );
  expect(await screen.findByText("روز سینه")).toBeTruthy();
  return screen.getByTestId("overview-duration-minutes");
}

function lastPayload(): CompleteWorkoutPayload {
  const call = mockedComplete.mock.calls.at(-1);
  if (!call) throw new Error("completeWorkout was not called");
  return call[1];
}

describe("card #51 · overview manual duration", () => {
  it("sends nothing extra when the field is left empty", async () => {
    mockedComplete.mockResolvedValue({} as never);
    await seedCompletedDraft();
    const input = await renderOverview();

    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));

    await waitFor(() => expect(mockedComplete).toHaveBeenCalledTimes(1));
    const payload = lastPayload();
    expect(payload).not.toHaveProperty("duration_minutes");
    expect(payload.client_session_uuid).toBe("sid-duration");
    expect(input.props.value).toBe("");
  });

  it("posts the typed minutes as duration_minutes", async () => {
    mockedComplete.mockResolvedValue({} as never);
    await seedCompletedDraft();
    const input = await renderOverview();

    await fireEvent.changeText(input, "۴۵");
    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));

    await waitFor(() => expect(mockedComplete).toHaveBeenCalledTimes(1));
    expect(lastPayload().duration_minutes).toBe(45);
  });

  it("blocks a 0 (a 400 on the API) and never sends it", async () => {
    await seedCompletedDraft();
    const input = await renderOverview();

    await fireEvent.changeText(input, "0");

    expect(await screen.findByText(/مدت باید بین ۱ تا ۱۴۴۰ دقیقه باشد/)).toBeTruthy();
    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));
    expect(mockedComplete).not.toHaveBeenCalled();
  });

  it("stocks the offline outbox with the typed duration", async () => {
    mockedOnline.mockReturnValue(false);
    onlineManager.setOnline(false);
    await seedCompletedDraft();
    const input = await renderOverview();

    await fireEvent.changeText(input, "40");
    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));

    await waitFor(async () => {
      const [entry] = await readWorkoutOutbox();
      expect(entry?.payload.duration_minutes).toBe(40);
      expect(entry?.clientSessionUuid).toBe("sid-duration");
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
    await seedCompletedDraft();
    const input = await renderOverview();

    await fireEvent.changeText(input, "45");
    await fireEvent.press(screen.getByRole("button", { name: "اتمام تمرین" }));

    expect(await screen.findByText("مدت باید بین ۱ تا ۱۴۴۰ دقیقه باشد.")).toBeTruthy();
    expect(screen.queryByText(/The workout duration must be/)).toBeNull();
  });
});
