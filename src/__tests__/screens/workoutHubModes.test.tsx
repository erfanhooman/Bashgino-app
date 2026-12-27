/**
 * Workout hub schedule modes (web parity).
 *
 * The hub branches on the active plan's `schedule_mode`:
 * - WEEKLY draws the 7-day strip, puts today's session (or the rest hero) on
 *   top, and removes the rest-day spotlight from the upcoming list;
 * - FLEXIBLE lists every dateless day as chips, suggests one in the hero and
 *   lists them all under «همه جلسه‌ها» — a `null` date must never reach a link.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import WorkoutHubScreen from "@/app/(app)/workout/index";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay, useWorkoutSessions } from "@/hooks/queries";
import { useOfflineWorkoutHub } from "@/hooks/useOfflineWorkout";
import { isoToday } from "@/services/offline/pack";
import { ThemeProvider } from "@/theme";
import { isoWeekday, shiftIsoDate } from "@bashgino/domain";
import type {
  InProgressWorkout,
  ScheduleOccurrence,
  WorkoutSchedule,
} from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), back: jest.fn(), replace: jest.fn() },
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

jest.mock("@/hooks/useOfflineWorkout", () => ({ useOfflineWorkoutHub: jest.fn() }));

jest.mock("@/hooks/queries", () => ({
  useWorkoutSessions: jest.fn(),
  useWorkoutDay: jest.fn(),
}));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(),
}));

const mockedHub = jest.mocked(useOfflineWorkoutHub);
const mockedSessions = jest.mocked(useWorkoutSessions);
const mockedDay = jest.mocked(useWorkoutDay);
const mockedCatalogue = jest.mocked(useExerciseCatalogueSlice);

const today = isoToday();
const todayWeekday = isoWeekday(today);

function daySummary(id: string, name: string, weekday: number | null) {
  return {
    id,
    name,
    day_number: 1,
    weekday,
    exercise_count: 2,
    set_count: 6,
    estimated_duration_minutes: 5,
  };
}

function occurrence(
  date: string | null,
  day: ReturnType<typeof daySummary>,
  extra: Partial<ScheduleOccurrence> = {},
): ScheduleOccurrence {
  return {
    date,
    weekday: date ? isoWeekday(date) : day.weekday,
    is_today: date === today,
    status: "SCHEDULED",
    day,
    ...extra,
  };
}

function scheduleOf(
  mode: NonNullable<WorkoutSchedule["plan"]>["schedule_mode"],
  days: ReturnType<typeof daySummary>[],
  occurrences: ScheduleOccurrence[],
  inProgress: InProgressWorkout[] = [],
): WorkoutSchedule {
  return {
    from: today,
    to: shiftIsoDate(today, 20),
    plan: {
      id: "plan-1",
      name: "برنامه قدرتی",
      goal: "STRENGTH",
      schedule_mode: mode,
      start_date: null,
      end_date: null,
      days,
    },
    occurrences,
    ...(inProgress.length ? { in_progress: inProgress } : {}),
  };
}

function draftOf(
  day: ReturnType<typeof daySummary>,
  date: string,
  completedSets: number,
): InProgressWorkout {
  return {
    client_session_uuid: `sid-${day.id}-${date}`,
    date,
    weekday: isoWeekday(date),
    started_at: `${date}T08:00:00.000Z`,
    updated_at: `${date}T08:30:00.000Z`,
    completed_sets: completedSets,
    day,
  };
}

function mockHub(schedule: WorkoutSchedule) {
  mockedHub.mockReturnValue({
    schedule: {
      data: schedule,
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    },
    today: {
      data: undefined,
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    },
    pack: null,
    packLoaded: true,
    packStale: false,
    isOfflineFallback: false,
  } as unknown as ReturnType<typeof useOfflineWorkoutHub>);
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

beforeEach(() => {
  jest.clearAllMocks();
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  mockedSessions.mockReturnValue({
    data: [],
    isLoading: false,
    isError: false,
    isRefetching: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useWorkoutSessions>);
  mockedDay.mockReturnValue({
    data: undefined,
    isLoading: false,
    isError: false,
    refetch: jest.fn(),
  } as unknown as ReturnType<typeof useWorkoutDay>);
  mockedCatalogue.mockReturnValue({
    data: { names: {}, images: {} },
    isLoading: false,
    isError: false,
  } as unknown as ReturnType<typeof useExerciseCatalogueSlice>);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

describe("workout hub · schedule modes", () => {
  it("WEEKLY · today's session is the hero and the upcoming list stays whole", async () => {
    const chest = daySummary("day-1", "روز سینه", todayWeekday);
    const legs = daySummary("day-2", "روز پا", (todayWeekday + 1) % 7);
    const back = daySummary("day-3", "روز زیربغل", (todayWeekday + 2) % 7);
    mockHub(
      scheduleOf(
        "WEEKLY",
        [chest, legs, back],
        [
          occurrence(today, chest),
          occurrence(shiftIsoDate(today, 1), legs),
          occurrence(shiftIsoDate(today, 2), back),
          occurrence(shiftIsoDate(today, 3), chest),
        ],
      ),
    );

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    expect(await screen.findByText("تمرین امروز")).toBeTruthy();
    expect(screen.getAllByText("روز سینه").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("شروع تمرین")).toBeTruthy();
    expect(screen.getByText("زمان تخمینی")).toBeTruthy();
    // Three future occurrences, none removed (today owns the hero).
    expect(screen.getByText("۳ جلسه آینده")).toBeTruthy();
  });

  it("WEEKLY · the rest-day spotlight is removed from the upcoming list", async () => {
    const chest = daySummary("day-1", "روز سینه", todayWeekday);
    const legs = daySummary("day-2", "روز پا", (todayWeekday + 1) % 7);
    const back = daySummary("day-3", "روز زیربغل", (todayWeekday + 2) % 7);
    mockHub(
      scheduleOf(
        "WEEKLY",
        [chest, legs, back],
        [
          occurrence(shiftIsoDate(today, 1), legs),
          occurrence(shiftIsoDate(today, 2), back),
          occurrence(shiftIsoDate(today, 3), chest),
        ],
      ),
    );

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    expect(await screen.findByText("امروز روز استراحت است")).toBeTruthy();
    expect(screen.getByText("جلسه بعدی شما")).toBeTruthy();
    // 3 upcoming minus the spotlight's session = 2 in the list.
    expect(screen.getByText("۲ جلسه آینده")).toBeTruthy();
  });

  it("FLEXIBLE · dateless days are chips and a suggestion, never a dated link", async () => {
    // No dates at all; the pinned weekday is today's, so it becomes the suggestion.
    const push = daySummary("flex-1", "روز بالاتنه", todayWeekday);
    const pull = daySummary("flex-2", "روز پایین‌تنه", null);
    mockHub(
      scheduleOf(
        "FLEXIBLE",
        [push, pull],
        [
          occurrence(null, push, { suggested: true }),
          occurrence(null, pull),
        ],
      ),
    );

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    expect(await screen.findByText("بدون تاریخ مشخص — هر وقت آماده‌ای")).toBeTruthy();
    expect(screen.getAllByText("پیشنهاد امروز").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("همه جلسه‌ها")).toBeTruthy();
    expect(screen.getAllByText("روز پایین‌تنه").length).toBeGreaterThanOrEqual(1);
    expect(screen.queryByText("جلسه‌های بعدی")).toBeNull();
  });

  it("FLEXIBLE · a completed day is never 'no open sessions' and stays repeatable", async () => {
    const push = daySummary("flex-1", "روز بالاتنه", todayWeekday);
    const pull = daySummary("flex-2", "روز پایین‌تنه", null);
    mockHub(
      scheduleOf(
        "FLEXIBLE",
        [push, pull],
        [
          occurrence(null, push, { suggested: true, status: "COMPLETED" }),
          occurrence(null, pull),
        ],
      ),
    );

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    // The completed suggestion renders its done state with «تمرین مجدد»…
    expect(await screen.findByText("تمرین امروز ثبت شد")).toBeTruthy();
    expect(screen.getByText("تمرین مجدد")).toBeTruthy();
    // …and the plan never claims there are no sessions left.
    expect(screen.queryByText("جلسه باز دیگری ندارد", { exact: false })).toBeNull();
    expect(screen.queryByText("همه جلسه‌ها انجام شد")).toBeNull();
    // Every other day stays listed and startable.
    expect(screen.getAllByText("روز پایین‌تنه").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("همه جلسه‌ها")).toBeTruthy();
  });

  it("WEEKLY · a draft left yesterday is listed under «در جریان» and opens its dated overview", async () => {
    const legs = daySummary("weekly-draft", "روز پا", (todayWeekday + 1) % 7);
    const yesterday = shiftIsoDate(today, -1);
    mockHub(scheduleOf("WEEKLY", [legs], [], [draftOf(legs, yesterday, 4)]));

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    expect(await screen.findByText("۱ تمرین ناتمام")).toBeTruthy();
    // Section heading + the card's amber badge.
    expect(screen.getAllByText("در جریان").length).toBeGreaterThanOrEqual(2);
    // The section sits on the hub even when today's slot is a rest day.
    expect(screen.getByText("امروز روز استراحت است")).toBeTruthy();

    fireEvent.press(screen.getByLabelText("ادامه تمرین روز پا"));
    expect(router.push).toHaveBeenCalledWith(`/workout/weekly-draft?date=${yesterday}`);
  });

  it("FLEXIBLE · the in-progress hero borrows the draft's date so «ادامه تمرین» resumes it", async () => {
    const upper = daySummary("flex-live", "روز بالاتنه", null);
    const yesterday = shiftIsoDate(today, -1);
    mockHub(
      scheduleOf(
        "FLEXIBLE",
        [upper],
        [occurrence(null, upper, { suggested: false, status: "IN_PROGRESS" })],
        [draftOf(upper, yesterday, 2)],
      ),
    );

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    expect(await screen.findByText(/در جریان — پیشرفت شما ذخیره شده است/)).toBeTruthy();
    fireEvent.press(screen.getByRole("button", { name: "ادامه تمرین" }));
    // The dated session URL finds the server draft; an undated one would start fresh.
    expect(router.push).toHaveBeenCalledWith(`/session/flex-live?date=${yesterday}`);
  });

  it("WEEKLY · the server's is_today flag never overrides the phone's calendar day", async () => {
    // 00:10 in Tehran is still "yesterday" in the UTC backend: an occurrence
    // flagged is_today for yesterday must not render as today's session.
    const chest = daySummary("day-1", "روز سینه", todayWeekday);
    mockHub(
      scheduleOf(
        "WEEKLY",
        [chest],
        [
          occurrence(shiftIsoDate(today, -1), chest, { is_today: true }),
          occurrence(shiftIsoDate(today, 1), chest),
        ],
      ),
    );

    await render(
      <Providers>
        <WorkoutHubScreen />
      </Providers>,
    );

    expect(await screen.findByText("امروز روز استراحت است")).toBeTruthy();
    expect(screen.queryByText("تمرین امروز")).toBeNull();
  });
});
