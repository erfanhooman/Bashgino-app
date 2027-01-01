/**
 * Card #51 (mobile) — history totals and the in-place PATCH edit.
 *
 * The history row answers "how long did I train?" twice: lifetime totals and
 * every session row. A hand-logged length (`duration_minutes`) wins over the
 * stopwatch delta, and an unknown length renders an em-dash — never ۰. Editing
 * a row goes through `PATCH /workout-sessions/<id>/` and patches the list from
 * the row the API answers with.
 */
import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import type { ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import WorkoutHistoryScreen from "@/app/workout/history";
import { SnackbarProvider } from "@/components/ui/overlay";
import { ApiError } from "@/services/api/client";
import {
  getPlanAdherence,
  getWorkoutSessions,
  updateWorkoutSession,
} from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import type { WorkoutSessionSummary } from "@bashgino/types";

jest.mock("expo-router", () => ({
  router: { back: jest.fn(), push: jest.fn(), replace: jest.fn() },
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/services/api/endpoints", () => ({
  getWorkoutSessions: jest.fn(),
  updateWorkoutSession: jest.fn(),
  getPlanAdherence: jest.fn(),
}));

const mockedList = jest.mocked(getWorkoutSessions);
const mockedPatch = jest.mocked(updateWorkoutSession);
const mockedAdherence = jest.mocked(getPlanAdherence);

function session(
  id: string,
  overrides: Partial<WorkoutSessionSummary> = {},
): WorkoutSessionSummary {
  return {
    id,
    client_profile: "cp-1",
    plan_day_id: "day-1",
    plan_day_name: `جلسه ${id}`,
    plan_name: "برنامه قدرتی",
    started_at: "2026-11-26T10:00:00.000Z",
    completed_at: "2026-11-26T10:45:00.000Z",
    status: "COMPLETED",
    client_notes: null,
    set_count: 3,
    completed_set_count: 3,
    exercise_count: 1,
    duration_minutes: null,
    duration_seconds: null,
    total_volume_kg: 1200,
    ...overrides,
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

beforeEach(() => {
  jest.clearAllMocks();
  onlineManager.setOnline(true);
  mockedAdherence.mockResolvedValue({
    from: "2026-11-17",
    to: "2026-12-16",
    plan: null,
    available: false,
    scheduled: 0,
    completed: 0,
    percent: null,
  });
  queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false, gcTime: 0 } },
  });
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
  onlineManager.setOnline(true);
});

async function renderHistory(rows: WorkoutSessionSummary[]) {
  mockedList.mockResolvedValue(rows);
  await render(
    <Providers>
      <WorkoutHistoryScreen />
    </Providers>,
  );
  await screen.findByText("تاریخچه تمرین");
  // The query resolves on a microtask; wait for the first row before asserting.
  await waitFor(() => expect(mockedList).toHaveBeenCalled());
}

describe("card #164 · performed-set breakdown", () => {
  it("expands a session's exercises and sets with their actual numbers", async () => {
    await renderHistory([
      session("sess-report", {
        plan_day_name: "روز سینه",
        completed_set_count: 2,
        set_count: 3,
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
      }),
    ]);

    const toggle = await screen.findByLabelText("جزئیات ست‌های روز سینه");
    // Collapsed by default — the row stays compact.
    expect(screen.queryByText("پرس سینه هالتر")).toBeNull();

    await fireEvent.press(toggle);

    expect(await screen.findByText("پرس سینه هالتر")).toBeTruthy();
    expect(screen.getByText("فلای سیم‌کش")).toBeTruthy();
    expect(screen.getByText("۴۲٫۵ کیلو × ۱۰ تکرار")).toBeTruthy();
    expect(screen.getByText("۴۲٫۵ کیلو × ۸ تکرار")).toBeTruthy();
    expect(screen.getByText("انجام نشد")).toBeTruthy();
    expect(screen.getByText("۲ از ۲ ست")).toBeTruthy();
    expect(screen.getByText("۰ از ۱ ست")).toBeTruthy();
  });
});

describe("card #51 · workout history duration", () => {
  it("renders an em-dash for an unknown length, never ۰", async () => {
    await renderHistory([session("sess-null")]);

    // The total tile shows "—"; the row shows "۳ ست · —" (not "۰ دقیقه").
    await waitFor(() => expect(screen.getAllByText("—").length).toBeGreaterThanOrEqual(1));
    expect(screen.getByText(/ست · —/)).toBeTruthy();
    expect(screen.queryByText(/دقیقه/)).toBeNull();
  });

  it("sums manual minutes together with derived stopwatch lengths", async () => {
    await renderHistory([
      // Hand-logged 50 minutes; the stopwatch delta disagrees (60s).
      session("sess-manual", { duration_minutes: 50, duration_seconds: 60 }),
      // Auto: 30 minutes derived from the timestamps.
      session("sess-auto", { duration_minutes: null, duration_seconds: 1800 }),
    ]);

    // 50 + 30 = 80 in the lifetime total.
    expect(await screen.findByText("۸۰ دقیقه")).toBeTruthy();
    // The row prefers the hand-logged value and flags it.
    expect(screen.getByText(/ست · ۵۰ دقیقه/)).toBeTruthy();
    expect(screen.getAllByText("دستی").length).toBe(1);
    expect(screen.getByText(/ست · ۳۰ دقیقه/)).toBeTruthy();
  });

  it("edits a row through PATCH and patching the cache updates total and row", async () => {
    mockedPatch.mockResolvedValue(
      session("sess-manual", {
        plan_day_name: "روز سینه",
        duration_minutes: 25,
        duration_seconds: 1500,
      }),
    );
    await renderHistory([
      session("sess-manual", { plan_day_name: "روز سینه", duration_minutes: 50, duration_seconds: 3000 }),
      session("sess-auto", { plan_day_name: "روز پا", duration_minutes: null, duration_seconds: 1800 }),
    ]);

    await fireEvent.press(await screen.findByText("روز سینه"));
    const input = await screen.findByTestId("history-duration-input");
    await fireEvent.changeText(input, "25");
    await fireEvent.press(screen.getByText("ذخیره"));

    await waitFor(() => expect(mockedPatch).toHaveBeenCalledTimes(1));
    expect(mockedPatch).toHaveBeenCalledWith("org-1", "sess-manual", { duration_minutes: 25 });

    // 25 + 30 = 55 in the total; the edited row reads ۲۵ دقیقه.
    expect(await screen.findByText("۵۵ دقیقه")).toBeTruthy();
    expect(screen.getByText(/ست · ۲۵ دقیقه/)).toBeTruthy();
  });

  it("clears the manual value with null so the length derives again", async () => {
    mockedPatch.mockResolvedValue(
      session("sess-manual", { duration_minutes: null, duration_seconds: 2700 }),
    );
    await renderHistory([
      session("sess-manual", { plan_day_name: "روز سینه", duration_minutes: 50, duration_seconds: 3000 }),
    ]);

    await fireEvent.press(await screen.findByText("روز سینه"));
    await screen.findByTestId("history-duration-input");
    await fireEvent.press(screen.getByLabelText("محاسبه خودکار مدت جلسه"));
    await fireEvent.press(screen.getByText("ذخیره"));

    await waitFor(() => expect(mockedPatch).toHaveBeenCalledTimes(1));
    expect(mockedPatch).toHaveBeenCalledWith("org-1", "sess-manual", { duration_minutes: null });
    // 45 minutes now derives from the timestamps; the manual badge is gone.
    expect(await screen.findByText(/ست · ۴۵ دقیقه/)).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("دستی")).toBeNull());
  });

  it("refuses to send an edit while offline", async () => {
    await renderHistory([
      session("sess-manual", { plan_day_name: "روز سینه", duration_minutes: 50, duration_seconds: 3000 }),
    ]);
    // Go offline only after the list is cached: a paused query would never
    // render a row, and the point here is the editor's own guard.
    await act(async () => {
      onlineManager.setOnline(false);
    });

    await fireEvent.press(await screen.findByText("روز سینه"));
    expect(
      await screen.findByText("برای ویرایش مدت جلسه به اینترنت نیاز است."),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText("ذخیره"));
    expect(mockedPatch).not.toHaveBeenCalled();
  });

  it("keeps the editor open with fa copy when the API forbids the edit", async () => {
    mockedPatch.mockRejectedValue(new ApiError("You can only edit your own workout sessions.", 403));
    await renderHistory([
      session("sess-manual", { plan_day_name: "روز سینه", duration_minutes: 50, duration_seconds: 3000 }),
    ]);

    await fireEvent.press(await screen.findByText("روز سینه"));
    await screen.findByTestId("history-duration-input");
    await fireEvent.changeText(await screen.findByTestId("history-duration-input"), "25");
    await fireEvent.press(screen.getByText("ذخیره"));

    // The English API sentence never reaches the trainee, and the sheet stays
    // open with the value so the failure is recoverable.
    expect(await screen.findByText("اجازهٔ ویرایش این جلسه را نداری.")).toBeTruthy();
    expect(screen.getByTestId("history-duration-input")).toBeTruthy();
    expect(screen.queryByText(/You can only edit/)).toBeNull();
  });

  it("reports a missing session with fa copy instead of the English 404 body", async () => {
    mockedPatch.mockRejectedValue(
      new ApiError("This workout session does not exist in the active space.", 404),
    );
    await renderHistory([
      session("sess-manual", { plan_day_name: "روز سینه", duration_minutes: 50, duration_seconds: 3000 }),
    ]);

    await fireEvent.press(await screen.findByText("روز سینه"));
    await screen.findByTestId("history-duration-input");
    await fireEvent.press(screen.getByText("ذخیره"));

    expect(await screen.findByText("این جلسه پیدا نشد.")).toBeTruthy();
  });
});
