/**
 * Card #52 — coach activity vocabulary and timeline ordering.
 *
 * These are the pure seams the two screens share: the badge mapping for the
 * three-value backend enum, the web-identical relative/Jalali last-workout
 * line, and the completion-first timeline order/highlight. Screen integration
 * lives in `coachHomeActivity` and `clientDossierTimeline`.
 */
import { formatJalaliDate } from "@bashgino/domain";
import { render } from "@testing-library/react-native";
import type { WorkoutSessionSummary } from "@bashgino/types";

import {
  ActivityBadge,
  isSessionCompletedToday,
  lastWorkoutLine,
  normalizeWorkoutStatus,
  relativeWorkoutTime,
  sessionTitle,
  sortSessionsNewestFirst,
} from "@/features/clients/activity";
import { ThemeProvider } from "@/theme";

function localIso(year: number, month: number, day: number, hour: number, minute = 0): string {
  return new Date(year, month, day, hour, minute).toISOString();
}

function session(
  id: string,
  startedAt: string,
  completedAt: string | null,
): WorkoutSessionSummary {
  return {
    id,
    client_profile: "client-1",
    plan_day_id: null,
    plan_day_name: id,
    plan_name: null,
    started_at: startedAt,
    completed_at: completedAt,
    status: completedAt ? "COMPLETED" : "IN_PROGRESS",
    client_notes: null,
    set_count: 0,
    completed_set_count: 0,
    exercise_count: 0,
    duration_minutes: null,
    duration_seconds: null,
    total_volume_kg: null,
  };
}

describe("card #52 · activity badge", () => {
  it("maps all three backend values to the web's fa/en labels", async () => {
    const renderBadge = (
      status: Parameters<typeof ActivityBadge>[0]["status"],
      locale: "fa" | "en" = "fa",
    ) =>
      render(
        <ThemeProvider>
          <ActivityBadge status={status} locale={locale} />
        </ThemeProvider>,
      );

    // Byte-for-byte `frontend/src/lib/translations.ts` §activity.
    expect((await renderBadge("completed_today")).getByText("امروز تمرین کرده")).toBeTruthy();
    expect((await renderBadge("idle")).getByText("امروز تمرینی ثبت نشده")).toBeTruthy();
    expect((await renderBadge("in_progress")).getByText("در حال تمرین")).toBeTruthy();

    expect((await renderBadge("completed_today", "en")).getByText("Trained today")).toBeTruthy();
    expect((await renderBadge("idle", "en")).getByText("No session today")).toBeTruthy();
    expect((await renderBadge("in_progress", "en")).getByText("Training now")).toBeTruthy();
  });

  it("degrades unknown or missing values to idle instead of inventing a state", () => {
    expect(normalizeWorkoutStatus(undefined)).toBe("idle");
    expect(normalizeWorkoutStatus(null)).toBe("idle");
    expect(normalizeWorkoutStatus("PAUSED")).toBe("idle");
    expect(normalizeWorkoutStatus("completed_today")).toBe("completed_today");
    expect(normalizeWorkoutStatus("in_progress")).toBe("in_progress");
  });
});

describe("card #52 · relative last-workout line", () => {
  const now = new Date(2026, 10, 26, 20, 0);

  const minutesAgo = (n: number) => new Date(now.getTime() - n * 60_000).toISOString();
  const hoursAgo = (n: number) => new Date(now.getTime() - n * 3_600_000).toISOString();
  const daysAgo = (n: number) => new Date(now.getTime() - n * 86_400_000).toISOString();

  it("follows the clock like the web: minutes, hours, yesterday, then days", () => {
    expect(relativeWorkoutTime(minutesAgo(0.3), "fa", now)).toBe("همین حالا");
    expect(relativeWorkoutTime(minutesAgo(1), "fa", now)).toBe("۱ دقیقه پیش");
    expect(relativeWorkoutTime(minutesAgo(5), "fa", now)).toBe("۵ دقیقه پیش");
    expect(relativeWorkoutTime(minutesAgo(1), "en", now)).toBe("1 minute ago");
    expect(relativeWorkoutTime(minutesAgo(5), "en", now)).toBe("5 minutes ago");

    expect(relativeWorkoutTime(hoursAgo(3), "fa", now)).toBe("۳ ساعت پیش");
    expect(relativeWorkoutTime(hoursAgo(3), "en", now)).toBe("3 hours ago");

    expect(relativeWorkoutTime(hoursAgo(26), "fa", now)).toBe("دیروز");
    expect(relativeWorkoutTime(daysAgo(3), "fa", now)).toBe("۳ روز پیش");
    expect(relativeWorkoutTime(daysAgo(3), "en", now)).toBe("3 days ago");
  });

  it("falls back to a Jalali date past a week, and never prints a negative age", () => {
    const old = daysAgo(40);
    expect(relativeWorkoutTime(old, "fa", now)).toBe(
      formatJalaliDate(old, { format: "medium" }),
    );

    // Clock skew: a couple of minutes ahead is "just now"; days ahead is bad
    // data and keeps the date the server actually sent.
    expect(relativeWorkoutTime(minutesAgo(-2), "fa", now)).toBe("همین حالا");
    expect(relativeWorkoutTime(daysAgo(-3), "fa", now)).toBe(
      formatJalaliDate(daysAgo(-3), { format: "medium" }),
    );

    expect(relativeWorkoutTime(null, "fa", now)).toBeNull();
    expect(relativeWorkoutTime("garbage", "fa", now)).toBeNull();
  });

  it("renders the dossier line in the web's exact copy", () => {
    expect(lastWorkoutLine(hoursAgo(2), "fa", now)).toBe("آخرین تمرین: ۲ ساعت پیش");
    expect(lastWorkoutLine(hoursAgo(2), "en", now)).toBe("Last workout: 2 hours ago");
    expect(lastWorkoutLine(null, "fa", now)).toBe("هنوز تمرینی ثبت نشده است");
    expect(lastWorkoutLine(null, "en", now)).toBe("No session logged yet");
    expect(lastWorkoutLine("not-a-date", "fa", now)).toBe("هنوز تمرینی ثبت نشده است");
  });
});

describe("card #52 · timeline titles", () => {
  it("falls back day name → plan name → the web's generic session label", () => {
    expect(sessionTitle({ plan_day_name: "روز سینه", plan_name: "هایپرتروفی" })).toBe("روز سینه");
    expect(sessionTitle({ plan_day_name: null, plan_name: "هایپرتروفی" })).toBe("هایپرتروفی");
    expect(sessionTitle({ plan_day_name: "  ", plan_name: "" })).toBe("جلسه تمرینی");
    expect(sessionTitle(null, "en")).toBe("Training session");
  });
});

describe("card #52 · timeline ordering and today highlight", () => {
  const now = new Date(2026, 10, 26, 20, 0);

  it("orders by completion stamp, newest first, without mutating the input", () => {
    const midnight = session(
      "midnight",
      localIso(2026, 10, 25, 23, 50),
      localIso(2026, 10, 26, 0, 20),
    );
    const morning = session(
      "morning",
      localIso(2026, 10, 26, 9, 0),
      localIso(2026, 10, 26, 10, 0),
    );
    const old = session(
      "old",
      localIso(2026, 10, 20, 9, 0),
      localIso(2026, 10, 20, 10, 0),
    );
    const input = [old, midnight, morning];

    expect(sortSessionsNewestFirst(input).map((row) => row.id)).toEqual([
      "morning",
      "midnight",
      "old",
    ]);
    expect(input.map((row) => row.id)).toEqual(["old", "midnight", "morning"]);
  });

  it("uses started_at only for unstamped rows", () => {
    const stampedLate = session(
      "stamped-late",
      localIso(2026, 10, 20, 9, 0),
      localIso(2026, 10, 21, 9, 0),
    );
    const unstampedNew = session("unstamped-new", localIso(2026, 10, 22, 9, 0), null);

    expect(sortSessionsNewestFirst([stampedLate, unstampedNew]).map((row) => row.id)).toEqual([
      "unstamped-new",
      "stamped-late",
    ]);
  });

  it("locks the today highlight to completed_at, not started_at", () => {
    const crossedMidnight = session(
      "midnight",
      localIso(2026, 10, 25, 23, 50),
      localIso(2026, 10, 26, 0, 20),
    );
    const yesterday = session(
      "yesterday",
      localIso(2026, 10, 25, 9, 0),
      localIso(2026, 10, 25, 10, 0),
    );
    const unstampedToday = session("unstamped", localIso(2026, 10, 26, 9, 0), null);

    expect(isSessionCompletedToday(crossedMidnight, now)).toBe(true);
    expect(isSessionCompletedToday(yesterday, now)).toBe(false);
    expect(isSessionCompletedToday(unstampedToday, now)).toBe(false);
  });
});
