/**
 * Coach activity vocabulary (card #52).
 *
 * One place owns how the three backend `workout_status` values become a badge,
 * how a completion stamp becomes a human last-workout line, and how the
 * dossier timeline orders/highlights rows. The coach desk and the dossier
 * therefore cannot drift apart.
 *
 * Copy is byte-for-byte the web roster's strings
 * (`frontend/src/lib/translations.ts` §activity and `frontend/src/lib/activity.ts`),
 * so a coach reading the phone and the desk sees the same three labels, the
 * same relative line and the same Jalali fallback.
 *
 * The backend enum has three values, but `in_progress` is not writable in this
 * release (no endpoint opens a session), so live payloads are honestly
 * two-state: `completed_today` or `idle`. The third mapping exists for
 * historical rows; the UI never invents it from a local timer.
 */
import { formatJalaliDate, toPersianDigits } from "@bashgino/domain";
import type { WorkoutActivityStatus, WorkoutSessionSummary } from "@bashgino/types";
import type { ViewStyle } from "react-native";

import { Badge, type BadgeTone } from "@/components/ui/surface";

/** The badge's visible label for each backend state, in both languages. */
export const ACTIVITY_LABELS = {
  fa: {
    in_progress: "در حال تمرین",
    completed_today: "امروز تمرین کرده",
    idle: "امروز تمرینی ثبت نشده",
  },
  en: {
    in_progress: "Training now",
    completed_today: "Trained today",
    idle: "No session today",
  },
} as const satisfies Record<"fa" | "en", Record<WorkoutActivityStatus, string>>;

export type ActivityLocale = keyof typeof ACTIVITY_LABELS;

/** The rest of the activity copy the roster header, line and timeline share. */
export const ACTIVITY_COPY = {
  fa: {
    lastWorkout: "آخرین تمرین",
    neverTrained: "هنوز تمرینی ثبت نشده است",
    justNow: "همین حالا",
    yesterday: "دیروز",
    today: "امروز",
    sessionFallback: "جلسه تمرینی",
    minute: "دقیقه پیش",
    hour: "ساعت پیش",
    day: "روز پیش",
  },
  en: {
    lastWorkout: "Last workout",
    neverTrained: "No session logged yet",
    justNow: "just now",
    yesterday: "yesterday",
    today: "Today",
    sessionFallback: "Training session",
    minute: { one: "minute ago", other: "minutes ago" },
    hour: { one: "hour ago", other: "hours ago" },
    day: { one: "day ago", other: "days ago" },
  },
} as const;

export const ACTIVITY_TONE: Record<WorkoutActivityStatus, BadgeTone> = {
  in_progress: "info",
  completed_today: "success",
  idle: "neutral",
};

/**
 * Runtime guard for a network value. An unknown/degraded value is `idle`, the
 * honest default the backend itself uses when the activity lookup fails.
 */
export function normalizeWorkoutStatus(
  status: WorkoutActivityStatus | string | null | undefined,
): WorkoutActivityStatus {
  return status === "completed_today" || status === "in_progress" ? status : "idle";
}

/** Activity pill used by the roster cards and the dossier header. */
export function ActivityBadge({
  status,
  locale = "fa",
  style,
}: {
  status: WorkoutActivityStatus | string | null | undefined;
  /** The app ships `fa`; `en` is the same table the web copy uses. */
  locale?: ActivityLocale;
  style?: ViewStyle;
}) {
  const normalized = normalizeWorkoutStatus(status);
  return (
    <Badge
      label={ACTIVITY_LABELS[locale][normalized]}
      tone={ACTIVITY_TONE[normalized]}
      style={style}
    />
  );
}

function numberText(value: number, locale: ActivityLocale): string {
  return locale === "fa" ? toPersianDigits(value) : String(value);
}

function unitLabel(
  locale: ActivityLocale,
  unit: "minute" | "hour" | "day",
  count: number,
): string {
  const value = ACTIVITY_COPY[locale][unit];
  if (typeof value === "string") return value;
  return count === 1 ? value.one : value.other;
}

/**
 * "۳ دقیقه پیش" / "3 minutes ago" for the last few days, then a Jalali date.
 *
 * A future or skewed stamp clamps to "just now" instead of printing a negative
 * duration; anything 7+ days old reads as an absolute Jalali date so an old
 * trainee does not show "47 days ago" forever. Mirrors the web's
 * `relativeWorkoutTime` question for question.
 */
export function relativeWorkoutTime(
  iso: string | null | undefined,
  locale: ActivityLocale = "fa",
  now: Date = new Date(),
): string | null {
  if (!iso) return null;
  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return null;

  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) {
    // A stamp a couple of minutes ahead is clock skew and reads as "just now";
    // a stamp days ahead is bad data, and "just now" would be a lie — show the
    // date the server actually sent instead.
    return minutes < -5
      ? formatJalaliDate(then, { locale, format: "medium" })
      : ACTIVITY_COPY[locale].justNow;
  }
  if (minutes < 60) {
    return `${numberText(minutes, locale)} ${unitLabel(locale, "minute", minutes)}`;
  }

  const hours = Math.floor(minutes / 60);
  if (hours < 24) {
    return `${numberText(hours, locale)} ${unitLabel(locale, "hour", hours)}`;
  }

  const days = Math.floor(hours / 24);
  if (days === 1) return ACTIVITY_COPY[locale].yesterday;
  if (days < 7) {
    return `${numberText(days, locale)} ${unitLabel(locale, "day", days)}`;
  }
  return formatJalaliDate(then, { locale, format: "medium" });
}

/**
 * "آخرین تمرین: ۲ ساعت پیش" — the dossier's and the roster's line. A trainee
 * who never finished a session says so instead of showing an empty date.
 */
export function lastWorkoutLine(
  iso: string | null | undefined,
  locale: ActivityLocale = "fa",
  now: Date = new Date(),
): string {
  const relative = relativeWorkoutTime(iso, locale, now);
  return relative
    ? `${ACTIVITY_COPY[locale].lastWorkout}: ${relative}`
    : ACTIVITY_COPY[locale].neverTrained;
}

/**
 * Day name → plan name → "جلسه تمرینی". Plan fields are nullable on the wire
 * (a session can outlive its plan day), and a row must never render blank.
 */
export function sessionTitle(
  session: Pick<WorkoutSessionSummary, "plan_day_name" | "plan_name"> | null | undefined,
  locale: ActivityLocale = "fa",
): string {
  const day = session?.plan_day_name?.trim();
  if (day) return day;
  const plan = session?.plan_name?.trim();
  if (plan) return plan;
  return ACTIVITY_COPY[locale].sessionFallback;
}

/** The stamp a timeline row is ordered and highlighted by. */
export function sessionStamp(
  session: Pick<WorkoutSessionSummary, "started_at" | "completed_at">,
): string {
  return session.completed_at ?? session.started_at;
}

/**
 * Newest first, completion-first. The server's own list is ordered by
 * `started_at`; a session begun before midnight and finished after it belongs
 * to today, so the coach's timeline orders by the completion stamp.
 */
export function sortSessionsNewestFirst<T extends Pick<WorkoutSessionSummary, "started_at" | "completed_at">>(
  sessions: readonly T[],
): T[] {
  const stamp = (session: T) => {
    const value = new Date(sessionStamp(session)).getTime();
    return Number.isNaN(value) ? 0 : value;
  };
  return [...sessions].sort((a, b) => {
    const delta = stamp(b) - stamp(a);
    if (delta !== 0) return delta;
    const started = new Date(b.started_at).getTime() - new Date(a.started_at).getTime();
    return Number.isNaN(started) ? 0 : started;
  });
}

/**
 * `completed_at` on the same local calendar day as `now`. A row without a
 * completion stamp is never highlighted — started-at is not the day key.
 */
export function isSessionCompletedToday(
  session: Pick<WorkoutSessionSummary, "completed_at">,
  now: Date = new Date(),
): boolean {
  if (!session.completed_at) return false;
  const completed = new Date(session.completed_at);
  if (Number.isNaN(completed.getTime())) return false;
  return (
    completed.getFullYear() === now.getFullYear() &&
    completed.getMonth() === now.getMonth() &&
    completed.getDate() === now.getDate()
  );
}
