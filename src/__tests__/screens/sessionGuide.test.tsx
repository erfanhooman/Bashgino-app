/**
 * M1–M6 — card #48 (mobile): the mid-workout guide gains muscle tags + the
 * two-view heatmap, and the stage itself opens the guide.
 *
 * The screen is driven for real (session machine, TanStack Query, pack
 * fallback); only the transport (`getExerciseDetail`), the day query and the
 * catalogue slice are mocked, exactly like the other runner screen tests.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { useLocalSearchParams } from "expo-router";
import type { ReactNode } from "react";
import { StyleSheet } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import SessionScreen from "@/app/session/[dayId]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useWorkoutDay } from "@/hooks/queries";
import { getExerciseDetail } from "@/services/api/endpoints";
import {
  isoToday,
  offlinePackStorageKey,
  type OfflinePackDocument,
} from "@/services/offline/pack";
import { darkTheme, lightTheme, ThemeProvider } from "@/theme";
import type { ExerciseDetail, Muscle, TrainingPlanDay, WorkoutDayDetail } from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
  useLocalSearchParams: jest.fn(() => ({ dayId: "day-1" })),
}));

jest.mock("expo-crypto", () => ({
  randomUUID: () => "uuid-guide",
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
  getExerciseDetail: jest.fn(),
}));

const mockedDetail = jest.mocked(getExerciseDetail);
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
  coach_instructions: "آرام و کنترل‌شده",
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

const workoutDay: WorkoutDayDetail = {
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

function muscle(id: string, fa: string, heatmapId: string | null): Muscle {
  return {
    id,
    canonical_name: `Muscle ${id}`,
    localized_name_fa: fa,
    heatmap_id: heatmapId,
  };
}

function detail(overrides: Partial<ExerciseDetail> = {}): ExerciseDetail {
  return {
    id: "ex-1",
    canonical_name: "Barbell Bench Press",
    translations: [
      {
        id: "t-fa",
        language_code: "fa",
        localized_name: "پرس سینه هالتر",
        description: null,
        instructions: null,
        coach_tips: null,
      },
    ],
    media: [],
    primary_muscles: [muscle("m-chest", "سینه", "chest")],
    secondary_muscles: [muscle("m-deltoid", "سرشانه", "deltoid_anterior")],
    ...overrides,
  };
}

function pack(): OfflinePackDocument {
  const storedDay: WorkoutDayDetail = { ...workoutDay, day };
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
      },
      occurrences: [],
    },
    days: { "day-1": storedDay },
    catalogue: {
      names: { "ex-1": "پرس سینه هالتر" },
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
  onlineManager.setOnline(true);
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
  mockedParams.mockReturnValue({ dayId: "day-1" });

  jest.mocked(useWorkoutDay).mockReturnValue({
    data: workoutDay,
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

  mockedDetail.mockResolvedValue(detail());
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
  onlineManager.setOnline(true);
});

const renderRunner = () => render(<Providers><SessionScreen /></Providers>);

async function openGuide() {
  await renderRunner();
  await screen.findByText("حرکت ۱ از ۳");
  await fireEvent.press(screen.getByRole("button", { name: "راهنمای حرکت" }));
  await screen.findByText("متوجه شدم");
}

describe("M1 · muscle tags and the heatmap", () => {
  it("renders Persian primary/secondary tags and paints both figures", async () => {
    mockedDetail.mockResolvedValue(
      detail({
        primary_muscles: [
          muscle("m-chest", "سینه", "chest"),
          muscle("m-triceps", "پشت بازو", "triceps"),
        ],
        secondary_muscles: [muscle("m-deltoid", "سرشانه", "deltoid_anterior")],
      }),
    );

    await openGuide();

    expect(await screen.findByText("عضله اصلی: سینه")).toBeTruthy();
    expect(screen.getByText("عضله اصلی: پشت بازو")).toBeTruthy();
    expect(screen.getByText("عضله کمکی: سرشانه")).toBeTruthy();
    const hidden = { includeHiddenElements: true } as const;
    expect(screen.getByTestId("muscle-heatmap", hidden)).toBeTruthy();
    expect(screen.getByText("نمای روبه‌رو", hidden)).toBeTruthy();
    expect(screen.getByText("نمای پشت", hidden)).toBeTruthy();

    // Primary, secondary and untouched regions carry distinct heat fills. RN's
    // SVG host receives colours as processed ARGB payloads, so compare that form.
    const argb = (hex: string) => 0xff000000 + parseInt(hex.slice(1), 16);
    const chest = await screen.findAllByTestId("muscle-region-chest", hidden);
    const fillOf = (node: (typeof chest)[number]) =>
      (node.props as { fill?: { payload?: number } }).fill?.payload;
    expect(fillOf(chest[0]!)).toBe(argb(lightTheme.heatPrimary));
    const deltoid = screen.getAllByTestId("muscle-region-deltoid_anterior", hidden);
    expect(fillOf(deltoid[0]!)).toBe(argb(lightTheme.heatSecondary));
    const calves = screen.getAllByTestId("muscle-region-calves", hidden);
    expect(fillOf(calves[0]!)).toBe(argb(lightTheme.heatSilhouette));
  });

  it("paints the silhouette and legend with the theme-invariant heat palette", async () => {
    mockedDetail.mockResolvedValue(
      detail({
        primary_muscles: [muscle("m-chest", "سینه", "chest")],
        secondary_muscles: [muscle("m-deltoid", "سرشانه", "deltoid_anterior")],
      }),
    );

    await openGuide();

    const hidden = { includeHiddenElements: true } as const;
    const argb = (hex: string) => 0xff000000 + parseInt(hex.slice(1), 16);
    const paintOf = (node: { props: unknown }) =>
      node.props as { fill?: { payload?: number }; stroke?: { payload?: number } };
    const flatStyle = (node: { props: { style?: unknown } }) =>
      (StyleSheet.flatten(node.props.style as never) ?? {}) as {
        backgroundColor?: string;
      };

    // The panel stays on the intentionally-dark inverse surface in both themes.
    const panel = await screen.findByTestId("muscle-heatmap", hidden);
    expect(flatStyle(panel).backgroundColor).toBe(lightTheme.inverseSurface);

    // Every body-base path and joint uses the silhouette fill + seam stroke.
    const silhouette = screen.getAllByTestId("muscle-silhouette", hidden);
    expect(silhouette.length).toBeGreaterThan(0);
    for (const node of silhouette) {
      expect(paintOf(node).fill?.payload).toBe(argb(lightTheme.heatSilhouette));
      expect(paintOf(node).stroke?.payload).toBe(argb(lightTheme.heatSeam));
    }

    // An untouched region reads as part of the silhouette, not as chart data.
    const calves = screen.getAllByTestId("muscle-region-calves", hidden);
    expect(paintOf(calves[0]!).fill?.payload).toBe(argb(lightTheme.heatSilhouette));

    // Legend dots follow the same heat tokens as the figure.
    expect(flatStyle(screen.getByTestId("muscle-legend-primary", hidden)).backgroundColor).toBe(
      lightTheme.heatPrimary,
    );
    expect(flatStyle(screen.getByTestId("muscle-legend-secondary", hidden)).backgroundColor).toBe(
      lightTheme.heatSecondary,
    );

    // The 25-region vocabulary is untouched; deep_core stays dormant.
    const regionIds = new Set(
      screen
        .getAllByTestId(/^muscle-region-/, hidden)
        .map((node) => (node.props as { testID?: string }).testID),
    );
    expect(regionIds.size).toBe(25);
    expect(regionIds.has("muscle-region-deep_core")).toBe(false);

    // Heat tokens are theme-invariant and pinned by the generated sync.
    expect(lightTheme.heatPrimary).toBe("#EF4444");
    expect(lightTheme.heatSecondary).toBe("#F97316");
    expect(lightTheme.heatSilhouette).toBe("#1E2630");
    expect(lightTheme.heatSeam).toBe("#111827");
    for (const key of ["heatPrimary", "heatSecondary", "heatSilhouette", "heatSeam"] as const) {
      expect(darkTheme[key]).toBe(lightTheme[key]);
    }
  });
});

describe("M2 · custom exercise (no muscle payload)", () => {
  it("stays path-free and still offers the prescription + instructions", async () => {
    mockedDetail.mockResolvedValue({
      id: "ex-1",
      name: "Custom Bench Variant",
      instructions: "Push.",
    });

    await openGuide();

    const hidden = { includeHiddenElements: true } as const;
    expect(screen.queryByTestId("muscle-heatmap", hidden)).toBeNull();
    expect(screen.queryByText(/عضله اصلی:/)).toBeNull();
    expect(screen.queryByText(/عضله کمکی:/)).toBeNull();
    expect(screen.getByText("۳ ست")).toBeTruthy();
    // The runner renders the coach note too; the sheet has its own copy.
    expect(screen.getAllByText("آرام و کنترل‌شده").length).toBeGreaterThan(0);
    expect(screen.getByText("متوجه شدم")).toBeTruthy();
  });
});

describe("M3 · muscles without a heatmap id", () => {
  it("shows the labels but never mounts the figure", async () => {
    mockedDetail.mockResolvedValue(
      detail({
        primary_muscles: [muscle("m-chest", "سینه", null)],
        secondary_muscles: [muscle("m-deltoid", "سرشانه", "")],
      }),
    );

    await openGuide();

    expect(await screen.findByText("عضله اصلی: سینه")).toBeTruthy();
    expect(screen.getByText("عضله کمکی: سرشانه")).toBeTruthy();
    expect(screen.queryByTestId("muscle-heatmap", { includeHiddenElements: true })).toBeNull();
  });
});

describe("M4 · airplane mode with the stored pack", () => {
  it("keeps prescription/instructions, skips the figure and explains why", async () => {
    onlineManager.setOnline(false);
    const fixture = pack();
    await AsyncStorage.setItem(offlinePackStorageKey(fixture), JSON.stringify(fixture));

    jest.mocked(useWorkoutDay).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      isRefetching: false,
      refetch: jest.fn(),
    } as unknown as ReturnType<typeof useWorkoutDay>);

    await openGuide();

    expect(
      await screen.findByText("جزئیات عضلانی در حالت آفلاین در دسترس نیست؛ تمرین را ادامه دهید."),
    ).toBeTruthy();
    expect(screen.queryByTestId("muscle-heatmap", { includeHiddenElements: true })).toBeNull();
    // The pack carries the prescription and the coach note, so the sheet is usable.
    expect(screen.getByText("۳ ست")).toBeTruthy();
    expect(screen.getAllByText("آرام و کنترل‌شده").length).toBeGreaterThan(0);
    expect(screen.getByText("متوجه شدم")).toBeTruthy();
    // A paused request must not even be attempted.
    expect(mockedDetail).not.toHaveBeenCalled();
  });
});

describe("M5 · deep_core is dormant in the SVG vocabulary", () => {
  it("keeps the label, paints the known region, ignores the missing one", async () => {
    mockedDetail.mockResolvedValue(
      detail({
        primary_muscles: [
          muscle("m-core", "مرکز عمقی", "deep_core"),
          muscle("m-chest", "سینه", "chest"),
        ],
        secondary_muscles: [],
      }),
    );

    await openGuide();

    expect(await screen.findByText("عضله اصلی: مرکز عمقی")).toBeTruthy();
    const hidden = { includeHiddenElements: true } as const;
    expect(screen.getByTestId("muscle-heatmap", hidden)).toBeTruthy();
    expect(screen.getAllByTestId("muscle-region-chest", hidden).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("muscle-region-deep_core", hidden)).toBeNull();
  });
});

describe("M6 · the stage itself opens the guide", () => {
  it("opens the same sheet as the Info button", async () => {
    await renderRunner();
    await screen.findByText("حرکت ۱ از ۳");

    // The Info affordance stays, the artwork gains the web's tap behaviour.
    expect(screen.getByRole("button", { name: "راهنمای حرکت" })).toBeTruthy();
    await fireEvent.press(screen.getByTestId("exercise-stage"));

    expect(await screen.findByText("متوجه شدم")).toBeTruthy();
    expect(mockedDetail).toHaveBeenCalledWith("ex-1");
    expect(await screen.findByText("عضله اصلی: سینه")).toBeTruthy();
  });
});
