/**
 * Card #53 / mobile — parent muscle-group filtering in the exercise picker.
 *
 * The live bug this suite guards: the picker's chips used to send
 * `muscle=chest|back|legs`, values the catalogue's muscle names never match, so
 * tapping a chip emptied the library. Parent chips now send
 * `parent_muscle_group` — and never `muscle`; a leaf chip sends `muscle` alone.
 *
 * Also pinned: labels/counts come from `GET /muscles/groups/` (including
 * `full_body` at 0), the chips fall back to the taxonomy constants when that
 * request fails, empty results show the empty state, and reopening the sheet
 * clears the previous filters.
 */
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import type { ExerciseListItem, Muscle, MuscleGroup } from "@bashgino/types";

import { ExercisePickerSheet } from "@/features/training/PlanDayCard";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";

jest.mock("@/services/api/endpoints", () => ({
  getExercises: jest.fn(),
  getMuscleGroups: jest.fn(),
  getMuscles: jest.fn(),
}));

const groups: MuscleGroup[] = [
  { key: "chest", label_fa: "سینه", label_en: "Chest", muscle_count: 5, exercise_count: 61 },
  { key: "back", label_fa: "پشت و زیربغل", label_en: "Back", muscle_count: 6, exercise_count: 84 },
  { key: "shoulders", label_fa: "شانه", label_en: "Shoulders", muscle_count: 4, exercise_count: 57 },
  { key: "arms", label_fa: "بازو و ساعد", label_en: "Arms", muscle_count: 8, exercise_count: 92 },
  { key: "core", label_fa: "مرکز بدن", label_en: "Core", muscle_count: 3, exercise_count: 38 },
  { key: "legs", label_fa: "پا", label_en: "Legs", muscle_count: 7, exercise_count: 96 },
  { key: "full_body", label_fa: "کل بدن", label_en: "Full body", muscle_count: 0, exercise_count: 0 },
];

const muscles: Muscle[] = [
  { id: "m-chest", canonical_name: "Pectoralis Major", localized_name_fa: "سینه بزرگ", body_part: "سینه" },
  { id: "m-biceps", canonical_name: "Biceps Brachii", localized_name_fa: "دوسر بازو", body_part: "بازو" },
  { id: "m-quad", canonical_name: "Quadriceps Femoris", localized_name_fa: "چهارسر ران", body_part: "ران و باسن" },
];

const exercise: ExerciseListItem = {
  id: "ex-1",
  canonical_name: "Barbell Bench Press",
  localized_name: "پرس سینه با هالتر",
  thumbnail_url: null,
  category: "strength",
  movement_pattern: "push",
  exercise_type: "compound",
  difficulty: "intermediate",
  primary_muscles: [],
  equipment: [],
  is_deprecated: false,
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
        <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

function picker(visible = true) {
  const onClose = jest.fn();
  const onSelect = jest.fn();
  const element = (
    <Providers>
      <ExercisePickerSheet visible={visible} onClose={onClose} onSelect={onSelect} />
    </Providers>
  );
  return { element, onClose, onSelect };
}

const renderPicker = () => render(picker().element);

/** `getExercises` has a default argument, so the recorded tuple is optional. */
const exerciseCalls = () =>
  jest.mocked(api.getExercises).mock.calls.map(([params]) => params ?? {});

beforeEach(() => {
  jest.clearAllMocks();
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  jest.mocked(api.getMuscleGroups).mockResolvedValue(groups);
  jest.mocked(api.getMuscles).mockResolvedValue(muscles);
  jest.mocked(api.getExercises).mockResolvedValue([exercise]);
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

describe("card #53 · parent muscle-group chips (mobile)", () => {
  it("renders the server's groups in order, including a zero-count full body chip", async () => {
    await renderPicker();

    expect(await screen.findByText("کل بدن ۰")).toBeTruthy();
    expect(screen.getByText("سینه ۶۱")).toBeTruthy();
    expect(api.getMuscleGroups).toHaveBeenCalledTimes(1);

    const rendered = screen
      .getAllByTestId(/^muscle-group-chip-(?!all$)/)
      .map((chip) => chip.props.testID as string);
    expect(rendered).toEqual([
      "muscle-group-chip-chest",
      "muscle-group-chip-back",
      "muscle-group-chip-shoulders",
      "muscle-group-chip-arms",
      "muscle-group-chip-core",
      "muscle-group-chip-legs",
      "muscle-group-chip-full_body",
    ]);
  });

  it("a parent chip sends parent_muscle_group and never muscle", async () => {
    await renderPicker();
    await fireEvent.press(await screen.findByTestId("muscle-group-chip-legs"));

    await waitFor(() => {
      expect(exerciseCalls().some((params) => params.parentMuscleGroup === "legs")).toBe(true);
    });

    // The old implementation sent `muscle: "legs"`, which matched nothing.
    for (const params of exerciseCalls()) {
      expect(params.muscle).toBeUndefined();
    }
    expect(screen.getByTestId("muscle-group-clear-legs")).toBeTruthy();
  });

  it("narrows from a parent to one leaf, never sends both scopes, and clears", async () => {
    await renderPicker();
    await fireEvent.press(await screen.findByTestId("muscle-group-chip-chest"));

    // Only the chest group's muscles are offered as leaves.
    expect(await screen.findByTestId("muscle-leaf-chip-m-chest")).toBeTruthy();
    expect(screen.queryByTestId("muscle-leaf-chip-m-biceps")).toBeNull();

    await fireEvent.press(screen.getByTestId("muscle-leaf-chip-m-chest"));
    await waitFor(() => {
      const calls = exerciseCalls();
      const last = calls[calls.length - 1];
      expect(last?.muscle).toBe("Pectoralis Major");
      expect(last?.parentMuscleGroup).toBeUndefined();
    });

    for (const params of exerciseCalls()) {
      expect(Boolean(params.muscle && params.parentMuscleGroup)).toBe(false);
    }

    // The active parent chip carries its own clear affordance.
    await fireEvent.press(screen.getByTestId("muscle-group-clear-chest"));
    await waitFor(() => {
      const calls = exerciseCalls();
      const last = calls[calls.length - 1];
      expect(last?.parentMuscleGroup).toBeUndefined();
      expect(last?.muscle).toBeUndefined();
    });
    expect(screen.queryByTestId("muscle-group-clear-chest")).toBeNull();
  });

  it("shows the empty state for a group with no published exercises (full_body)", async () => {
    jest.mocked(api.getExercises).mockResolvedValue([]);
    await renderPicker();

    await fireEvent.press(await screen.findByTestId("muscle-group-chip-full_body"));

    await waitFor(() => {
      const calls = exerciseCalls();
      expect(calls[calls.length - 1]).toMatchObject({ parentMuscleGroup: "full_body" });
    });
    expect(await screen.findByTestId("exercise-picker-empty")).toBeTruthy();
    expect(screen.getByText("حرکتی با این مشخصات پیدا نشد.")).toBeTruthy();
    // full_body has no muscles, so it offers no leaf chips either.
    expect(screen.queryByTestId(/^muscle-leaf-chip-/)).toBeNull();
  });

  it("falls back to the taxonomy constants when the groups request fails", async () => {
    jest.mocked(api.getMuscleGroups).mockRejectedValue(new Error("offline"));
    await renderPicker();

    expect(await screen.findByTestId("muscle-group-chip-chest")).toBeTruthy();
    expect(screen.getByTestId("muscle-group-chip-full_body")).toBeTruthy();
    // Fallback labels, without invented counts.
    expect(screen.getByText("پشت و زیربغل")).toBeTruthy();
    expect(screen.queryByText(/^سینه \d/)).toBeNull();
  });

  it("resets search and muscle filters when the sheet is reopened", async () => {
    const onClose = jest.fn();
    const onSelect = jest.fn();
    const tree = (visible: boolean) => (
      <Providers>
        <ExercisePickerSheet visible={visible} onClose={onClose} onSelect={onSelect} />
      </Providers>
    );

    const view = await render(tree(true));
    // Wait for the initial (unfiltered) catalogue to settle before typing.
    await screen.findByText("پرس سینه با هالتر");
    await fireEvent.changeText(screen.getByPlaceholderText("نام حرکت"), "پرس");
    await fireEvent.press(await screen.findByTestId("muscle-group-chip-chest"));
    // The pressed state starts a filtered fetch; let Query's batch timer fire
    // inside act before the close/reopen phase.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await screen.findByTestId("muscle-group-clear-chest");

    // Close, drop the cache so the reopened sheet must issue a fresh request,
    // then open again — the previous filters must be gone from UI and query.
    const before = jest.mocked(api.getExercises).mock.calls.length;
    await view.rerender(tree(false));
    await act(async () => {
      queryClient.clear();
      // clear() notifies observers on Query's batch timer; let it fire here.
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await view.rerender(tree(true));

    expect(await screen.findByPlaceholderText("نام حرکت")).toHaveProp("value", "");
    expect(screen.queryByTestId("muscle-group-clear-chest")).toBeNull();

    await waitFor(() => {
      const fresh = exerciseCalls().slice(before);
      expect(
        fresh.some(
          (params) =>
            params.q === undefined &&
            params.parentMuscleGroup === undefined &&
            params.muscle === undefined &&
            params.equipment === undefined,
        ),
      ).toBe(true);
    });

    // The reopened catalogue settles before teardown; this also flushes
    // Query's batched notifications inside act instead of after the test.
    expect(await screen.findByText("پرس سینه با هالتر")).toBeTruthy();
  });
});
