/**
 * Mobile half of card #44 — builder draft autosave + recovery.
 *
 * The phone editor mirrors every confirmed edit into AsyncStorage under the
 * same `bashgino_plan_draft_<templateId>` key the web client uses, and offers
 * the entry back after an accidental close. The specs pin the seven outcomes
 * the card names:
 *
 *   T1 persist/reload   — an edit is written as a v1 payload and re-offered on
 *                         the next mount;
 *   T2 save clears      — a successful save deletes the entry;
 *   T3 discard clears   — the quiet action deletes it without touching the
 *                         editor;
 *   T4 close restores   — applying a draft replaces days/meta/schedule/
 *                         assignees, marks the editor dirty and keeps the entry;
 *   T5 deep-link rule   — `?tab=` opens sheets and never reads/writes a draft;
 *   T6 storage guards   — quota failures never break the editor, and every
 *                         rejected entry (version, date, TTL, shape, foreign
 *                         id, corrupt JSON) is removed without a throw;
 *   T7 partial failure  — a content save whose assignment PUT fails keeps the
 *                         draft and stays dirty (the #65 contract).
 *
 * The meta-sheet footer is also pinned: dirty marks on confirm, not on open.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, fireEvent, render, waitFor } from "@testing-library/react-native";
import { router } from "expo-router";
import type { ReactElement, ReactNode } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import TrainingBuilderScreen from "@/app/training/builder/[id]";
import { SnackbarProvider } from "@/components/ui/overlay";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { ThemeProvider } from "@/theme";
import {
  formatJalaliDate,
  planDraftStorageKey,
  type PlanDayDraft,
  type PlanDraftSnapshot,
} from "@bashgino/domain";
import type { ClientProfile, PlanTemplate } from "@bashgino/types";

const mockParams: { current: Record<string, string | string[] | undefined> } = { current: {} };

jest.mock("expo-router", () => ({
  router: { push: jest.fn(), replace: jest.fn(), back: jest.fn() },
  useLocalSearchParams: () => mockParams.current,
  Link: ({ children }: { children: ReactNode }) => children,
}));

jest.mock("@/store/session", () => ({ useOrgId: () => "org-1" }));

jest.mock("@/hooks/useRequireRole", () => ({ useRequireRole: jest.fn() }));

jest.mock("@/components/AppHeader", () => ({ AppHeader: () => null }));

jest.mock("@/hooks/queries", () => ({
  useClients: jest.fn(),
  usePlanTemplate: jest.fn(),
}));

jest.mock("@/hooks/useExerciseArtwork", () => ({
  useExerciseCatalogueSlice: jest.fn(() => ({
    data: { images: {}, names: {} },
    isLoading: false,
    isError: false,
  })),
}));

jest.mock("@/services/api/endpoints", () => ({
  getPlanTemplates: jest.fn(),
  createPlanTemplate: jest.fn(),
  updatePlanTemplate: jest.fn(),
  setPlanTemplateAssignments: jest.fn(),
}));

const metrics = {
  frame: { x: 0, y: 0, width: 390, height: 844 },
  insets: { top: 0, left: 0, right: 0, bottom: 0 },
};

// One client per test: mutations keep a GC timer alive after unmount, so the
// suite must tear the cache down explicitly or Jest never exits.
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

const renderScreen = (ui: ReactElement) => render(<Providers>{ui}</Providers>);

function plan(overrides: Partial<PlanTemplate> = {}): PlanTemplate {
  return {
    id: "tpl-1",
    organization: "org-1",
    name: "برنامه قدرتی",
    description: null,
    goal: "STRENGTH",
    schedule_mode: "WEEKLY",
    day_count: 0,
    exercise_count: 0,
    assigned_count: 0,
    is_ready: false,
    can_manage: true,
    days: [],
    assignments: [],
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

/** One-day plan whose single exercise is what makes "Save & assign" legal. */
function assignablePlan(overrides: Partial<PlanTemplate> = {}): PlanTemplate {
  return plan({
    day_count: 1,
    exercise_count: 1,
    assignments: [{ client_profile: "c1", client_name: "سارا محمدی", is_active: true }],
    days: [
      {
        id: "day-1",
        day_number: 1,
        name: "روز اول",
        order_index: 0,
        exercises: [
          {
            id: "row-1",
            exercise: "ex-1",
            exercise_name: "پرس سینه",
            order_index: 0,
            target_sets: 3,
            target_reps: "10-12",
            rest_interval_seconds: 90,
          },
        ],
      },
    ],
    ...overrides,
  });
}

function client(id: string, name: string): ClientProfile {
  return {
    id,
    organization: "org-1",
    status: "ACTIVE",
    notes: null,
    user: { full_name: name } as ClientProfile["user"],
    primary_coach: null,
    workout_status: "idle",
    last_workout_completed_at: null,
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
  };
}

type QueryStub<T> = {
  data: T;
  isLoading: false;
  isError: false;
  isRefetching: false;
  refetch: jest.Mock;
};

function queryStub<T>(data: T): QueryStub<T> {
  return { data, isLoading: false, isError: false, isRefetching: false, refetch: jest.fn() };
}

function stubBuilder(template: PlanTemplate, clients: ClientProfile[] = []) {
  jest.mocked(usePlanTemplate).mockReturnValue(
    queryStub(template) as unknown as ReturnType<typeof usePlanTemplate>,
  );
  jest
    .mocked(useClients)
    .mockReturnValue(queryStub(clients) as unknown as ReturnType<typeof useClients>);
}

/* ─────────────────────────────── draft fixtures ───────────────────────────── */

function draftDay(): PlanDayDraft {
  return {
    key: "draft-day",
    name: "روز از پیش‌نویس",
    collapsed: false,
    weekday: 2,
    scheduledDate: null,
    exercises: [
      {
        key: "draft-ex",
        exerciseId: "ex-1",
        name: "پرس سینه",
        canonicalName: "Barbell Bench Press",
        muscleLabels: ["سینه"],
        equipmentLabels: ["هالتر"],
        sets: 4,
        reps: "8-10",
        repsList: null,
        supersetGroup: null,
        durationSeconds: null,
        weightKg: null,
        rpe: null,
        restSeconds: 90,
        tempo: "",
        instructions: "",
      },
    ],
  };
}

/** A structurally valid v1 record; `overrides` lets the guard specs corrupt it. */
function draftRecord(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    v: 1,
    templateId: "tpl-1",
    savedAt: new Date(Date.now() - 60_000).toISOString(),
    days: [draftDay()],
    meta: { name: "نسخه پیش‌نویس مربی", goal: "STRENGTH", customGoal: "", description: "" },
    scheduleMode: "WEEKLY",
    assignees: ["c1"],
    ...overrides,
  };
}

async function seedDraft(record: Record<string, unknown> = draftRecord(), templateId = "tpl-1") {
  await AsyncStorage.setItem(planDraftStorageKey(templateId), JSON.stringify(record));
  // Seeding is the test's own write, not the editor's: drop the call record so
  // "the builder never wrote" stays a meaningful assertion.
  jest.mocked(AsyncStorage.setItem).mockClear();
  return record;
}

async function storedSnapshot(templateId = "tpl-1"): Promise<PlanDraftSnapshot | null> {
  const raw = await AsyncStorage.getItem(planDraftStorageKey(templateId));
  return raw ? (JSON.parse(raw) as PlanDraftSnapshot) : null;
}

/** Wait for the debounced write to reach storage, then return the payload. */
async function waitForDraft(templateId = "tpl-1", calls = 1): Promise<PlanDraftSnapshot> {
  await waitFor(() => expect(AsyncStorage.setItem).toHaveBeenCalledTimes(calls), { timeout: 3000 });
  const snapshot = await storedSnapshot(templateId);
  expect(snapshot).not.toBeNull();
  return snapshot as PlanDraftSnapshot;
}

/** The draft read on mount is async; negative assertions must wait for it. */
async function waitForDraftRead(templateId = "tpl-1") {
  await waitFor(() =>
    expect(AsyncStorage.getItem).toHaveBeenCalledWith(planDraftStorageKey(templateId)),
  );
}

async function waitForRemoval(templateId = "tpl-1") {
  await waitFor(() =>
    expect(AsyncStorage.removeItem).toHaveBeenCalledWith(planDraftStorageKey(templateId)),
  );
  await act(async () => {
    await Promise.resolve();
  });
}

beforeEach(async () => {
  queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false, gcTime: 0 },
    },
  });
  jest.clearAllMocks();
  mockParams.current = { id: "tpl-1" };
  jest.mocked(api.getPlanTemplates).mockResolvedValue([]);
  await AsyncStorage.clear();
});

afterEach(() => {
  queryClient.clear();
  queryClient.unmount();
});

/* ─────────────────────────────────── T1 ───────────────────────────────────── */

describe("card #44 · T1 persist / reload", () => {
  it("writes a v1 payload for the edited content and offers it back on the next mount", async () => {
    stubBuilder(assignablePlan());
    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // Open the meta sheet, change the title and confirm — one real edit.
    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(
      await screen.findByDisplayValue("برنامه قدرتی"),
      "برنامه قدرتی — نسخه موبایل",
    );
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    const draft = await waitForDraft();
    expect(draft.v).toBe(1);
    expect(draft.templateId).toBe("tpl-1");
    expect(draft.meta.name).toBe("برنامه قدرتی — نسخه موبایل");
    expect(draft.scheduleMode).toBe("WEEKLY");
    expect(draft.assignees).toEqual(["c1"]);
    expect(draft.days).toHaveLength(1);
    expect(Number.isNaN(Date.parse(draft.savedAt))).toBe(false);
    expect(Date.now() - Date.parse(draft.savedAt)).toBeLessThan(60_000);

    // Reload: the fresh mount finds the entry and offers it back.
    await screen.unmount();
    const reloaded = await renderScreen(<TrainingBuilderScreen />);
    expect(await reloaded.findByText("پیش‌نویس ذخیره‌نشده")).toBeTruthy();
    expect(reloaded.getByRole("button", { name: "بازیابی پیش‌نویس" })).toBeTruthy();
  });
});

/* ─────────────────────────────────── T2 ───────────────────────────────────── */

describe("card #44 · T2 save clears", () => {
  it("removes the stored entry once the server has the document", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest.mocked(api.setPlanTemplateAssignments).mockResolvedValue(undefined as never);
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی")]);

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "برنامه قدرتی — ذخیره");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));
    await waitForDraft();

    await fireEvent.press(await screen.findByRole("button", { name: "ذخیره و تخصیص" }));
    await waitFor(() => expect(router.replace).toHaveBeenCalledTimes(1));

    await waitForRemoval();
    expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).toBeNull();
  });
});

/* ─────────────────────────────────── T3 ───────────────────────────────────── */

describe("card #44 · T3 discard clears", () => {
  it("deletes the entry without applying it or touching the editor", async () => {
    await seedDraft();
    stubBuilder(plan());

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await screen.findByText("پیش‌نویس ذخیره‌نشده");

    await fireEvent.press(screen.getByRole("button", { name: "حذف پیش‌نویس" }));

    await waitForRemoval();
    expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).toBeNull();
    expect(screen.queryByText("پیش‌نویس ذخیره‌نشده")).toBeNull();
    // The editor still shows the server document and is not dirty.
    expect(screen.getByText("برنامه قدرتی")).toBeTruthy();
    expect(screen.queryByText("ذخیره نشده")).toBeNull();
    expect(screen.queryByText("روز از پیش‌نویس")).toBeNull();
  });
});

/* ─────────────────────────────────── T4 ───────────────────────────────────── */

describe("card #44 · T4 accidental close restores", () => {
  it("applies days, meta, schedule and assignees, marks dirty and keeps the entry", async () => {
    const record = await seedDraft();
    stubBuilder(plan(), [client("c1", "سارا محمدی"), client("c2", "رضا کریمی")]);

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    // The offer names the moment the draft was written.
    const savedAtLabel = formatJalaliDate(record.savedAt as string, { showTime: true });
    expect(await screen.findByText(new RegExp(savedAtLabel))).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "بازیابی پیش‌نویس" }));

    // Applied: draft title, draft day, and the unsaved badge are on screen.
    expect(screen.getByText("نسخه پیش‌نویس مربی")).toBeTruthy();
    expect(screen.getByText("روز از پیش‌نویس")).toBeTruthy();
    expect(screen.getByText("ذخیره نشده")).toBeTruthy();
    expect(screen.queryByText("پیش‌نویس ذخیره‌نشده")).toBeNull();

    // Storage kept: the entry is still there (the next write refreshes it).
    expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).not.toBeNull();
    await waitFor(
      async () => expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).not.toBeNull(),
      { timeout: 3000 },
    );
  });
});

/* ─────────────────────────────────── T5 ───────────────────────────────────── */

describe("card #44 · T5 deep links never touch drafts", () => {
  it("a ?tab=info entry opens the sheet and writes nothing", async () => {
    stubBuilder(plan());
    mockParams.current = { id: "tpl-1", tab: "info" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("اطلاعات برنامه");
    await waitForDraftRead();

    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
    expect(screen.queryByText("ذخیره نشده")).toBeNull();
    expect(screen.queryByText("پیش‌نویس ذخیره‌نشده")).toBeNull();
  });

  it("a ?tab=students entry opens assignment without rewriting a stored draft", async () => {
    const record = await seedDraft();
    const raw = JSON.stringify(record);
    stubBuilder(plan(), [client("c1", "سارا محمدی")]);
    mockParams.current = { id: "tpl-1", tab: "students" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("تخصیص برنامه");
    await waitForDraftRead();

    // Opening the sheet neither rewrites nor deletes the stored draft.
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).toBe(raw);
    expect(screen.queryByText("ذخیره نشده")).toBeNull();
  });

  it("a read-only plan is never offered a draft and never writes", async () => {
    const record = await seedDraft();
    const raw = JSON.stringify(record);
    stubBuilder(plan({ can_manage: false }));
    mockParams.current = { id: "tpl-1", tab: "students" };

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("فقط مشاهده");
    // Give the mount effects their turn before asserting the absence of I/O.
    await act(async () => {
      await Promise.resolve();
    });

    expect(AsyncStorage.getItem).not.toHaveBeenCalledWith(planDraftStorageKey("tpl-1"));
    expect(screen.queryByText("پیش‌نویس ذخیره‌نشده")).toBeNull();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).toBe(raw);
  });
});

/* ─────────────────────────────────── T6 ───────────────────────────────────── */

describe("card #44 · T6 storage guards", () => {
  const expired = new Date(Date.now() - 15 * 24 * 60 * 60 * 1000).toISOString();
  const rejected: { name: string; raw: string }[] = [
    { name: "a corrupt JSON blob", raw: "{not json" },
    { name: "another template's id", raw: JSON.stringify(draftRecord({ templateId: "tpl-2" })) },
    { name: "an unknown schema version", raw: JSON.stringify(draftRecord({ v: 2 })) },
    { name: "a payload without a version", raw: JSON.stringify(draftRecord({ v: undefined })) },
    { name: "an unparsable savedAt", raw: JSON.stringify(draftRecord({ savedAt: "not-a-date" })) },
    { name: "a draft past the 14-day TTL", raw: JSON.stringify(draftRecord({ savedAt: expired })) },
    { name: "days that are not a list", raw: JSON.stringify(draftRecord({ days: "nope" })) },
    { name: "a day without exercises", raw: JSON.stringify(draftRecord({ days: [{ key: "d" }] })) },
  ];

  it.each(rejected)("$name is deleted and never offered", async ({ raw }) => {
    await AsyncStorage.setItem(planDraftStorageKey("tpl-1"), raw);
    stubBuilder(plan());

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");
    await waitForRemoval();

    expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).toBeNull();
    expect(screen.queryByText("پیش‌نویس ذخیره‌نشده")).toBeNull();
    expect(screen.queryByText("ذخیره نشده")).toBeNull();
  });

  it("a rejected write (storage full) never breaks the editor, and the next edit retries", async () => {
    jest.mocked(AsyncStorage.setItem).mockRejectedValueOnce(new Error("QuotaExceeded"));
    stubBuilder(plan());

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "اولین تلاش");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    // The failed write is awaited (800 ms debounce) before we assert recovery.
    await waitFor(() => expect(AsyncStorage.setItem).toHaveBeenCalledTimes(1), { timeout: 3000 });
    expect(await AsyncStorage.getItem(planDraftStorageKey("tpl-1"))).toBeNull();
    // The editor kept the edit and the dirty marker.
    expect(screen.getByText("اولین تلاش")).toBeTruthy();
    expect(screen.getByText("ذخیره نشده")).toBeTruthy();

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("اولین تلاش"), "دومین تلاش");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));

    const draft = await waitForDraft("tpl-1", 2);
    expect(draft.meta.name).toBe("دومین تلاش");
  });
});

/* ─────────────────────────────────── T7 ───────────────────────────────────── */

describe("card #44 · T7 partial failure keeps the draft", () => {
  it("a content save whose assignment fails keeps the entry and the dirty state", async () => {
    jest.mocked(api.updatePlanTemplate).mockResolvedValue(assignablePlan());
    jest
      .mocked(api.setPlanTemplateAssignments)
      .mockRejectedValue(new Error("ارتباط با سرور برقرار نشد."));
    stubBuilder(assignablePlan(), [client("c1", "سارا محمدی")]);

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "برنامه قدرتی — آفلاین");
    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));
    await waitForDraft();

    await fireEvent.press(await screen.findByRole("button", { name: "ذخیره و تخصیص" }));
    expect(
      await screen.findByText(
        "برنامه ذخیره شد، اما تخصیص شاگردان انجام نشد: ارتباط با سرور برقرار نشد.",
      ),
    ).toBeTruthy();

    // The recovery entry survived the partial save, and the editor is dirty.
    const snapshot = await storedSnapshot();
    expect(snapshot?.meta.name).toBe("برنامه قدرتی — آفلاین");
    expect(screen.getByText("ذخیره نشده")).toBeTruthy();
    expect(AsyncStorage.removeItem).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
  });
});

/* ─────────────────────────────── dirty timing ─────────────────────────────── */

describe("card #44 · dirty semantics", () => {
  it("marks dirty on confirm, not when the meta sheet opens", async () => {
    stubBuilder(plan());

    const screen = await renderScreen(<TrainingBuilderScreen />);
    await screen.findByText("برنامه قدرتی");

    await fireEvent.press(screen.getByRole("button", { name: "ویرایش اطلاعات" }));
    await screen.findByText("اطلاعات برنامه");

    // Opening the sheet is navigation, not an edit: nothing is dirty, nothing
    // is written, even though the inputs are live.
    expect(screen.queryByText("ذخیره نشده")).toBeNull();
    await waitForDraftRead();
    expect(AsyncStorage.setItem).not.toHaveBeenCalled();

    await fireEvent.changeText(await screen.findByDisplayValue("برنامه قدرتی"), "پس از تأیید");
    expect(screen.queryByText("ذخیره نشده")).toBeNull();

    await fireEvent.press(screen.getByRole("button", { name: "ذخیره اطلاعات" }));
    expect(screen.getByText("ذخیره نشده")).toBeTruthy();
    await waitForDraft();
  });
});
