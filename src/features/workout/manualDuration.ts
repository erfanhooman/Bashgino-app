/**
 * Manual session duration (card #51) — the rules the API enforces, in one
 * place so the finish card, the history editor and the outbox agree.
 *
 * The contract (final, backend `CompleteWorkoutSubmissionSerializer` and
 * `WorkoutSessionDurationPatchSerializer`):
 * - whole minutes, 1..1440;
 * - `null`/omitted = derive the length from `started_at`/`completed_at`;
 * - `0` is a 400 — it means "missing", so the client must never send it;
 * - a re-POST of `complete/` keeps the first value (never an edit path), a
 *   correction is `PATCH /workout-sessions/<id>/` with the same rules.
 */
import { toAsciiDigits, toPersianDigits } from "@bashgino/domain";
import type { WorkoutSessionSummary } from "@bashgino/types";

export const MANUAL_DURATION_MIN = 1;
export const MANUAL_DURATION_MAX = 1440;
/** One tap of the gym-floor −/+ stepper. */
export const MANUAL_DURATION_STEP = 5;
/** Byte-identical to the web client's `DURATION_MINUTES_RANGE_MESSAGE`. */
export const MANUAL_DURATION_RANGE_MESSAGE = `مدت باید بین ${toPersianDigits(
  MANUAL_DURATION_MIN,
)} تا ${toPersianDigits(MANUAL_DURATION_MAX)} دقیقه باشد.`;

/** `null` = auto (derive from timestamps); a number is what the trainee typed. */
export type ManualDuration = number | null;

/**
 * Digits of the numeric field → minutes. Persian/Arabic-Indic digits are
 * normalised first (the OS keyboard may emit them), non-digits are dropped,
 * and an empty field is `null` — never `0`.
 */
export function parseManualDurationInput(text: string): ManualDuration {
  const digits = toAsciiDigits(text ?? "").replace(/\D/g, "").slice(0, 4);
  if (!digits) return null;
  return Number(digits);
}

export function isValidManualDuration(value: ManualDuration): boolean {
  if (value === null) return true;
  return (
    Number.isInteger(value) && value >= MANUAL_DURATION_MIN && value <= MANUAL_DURATION_MAX
  );
}

export function manualDurationError(value: ManualDuration): string | null {
  if (isValidManualDuration(value)) return null;
  return MANUAL_DURATION_RANGE_MESSAGE;
}

/**
 * The payload fragment for `complete/`. An empty field contributes no key at
 * all (the server derives), and an invalid number contributes nothing either —
 * the button is already disabled, this is the second guard that keeps a 0 or a
 * 5000 off the wire.
 */
export function manualDurationPayload(value: ManualDuration): {
  duration_minutes?: number;
} {
  return value !== null && isValidManualDuration(value) ? { duration_minutes: value } : {};
}

/** Stepper: from empty, + starts at one step and − stays empty ("auto"). */
export function stepManualDuration(
  value: ManualDuration,
  delta: number,
  step: number = MANUAL_DURATION_STEP,
): ManualDuration {
  if (value === null) return delta > 0 ? Math.max(MANUAL_DURATION_MIN, step) : null;
  const next = value + delta * step;
  return Math.min(MANUAL_DURATION_MAX, Math.max(MANUAL_DURATION_MIN, next));
}

type DurationFields = Pick<WorkoutSessionSummary, "duration_minutes" | "duration_seconds">;

/**
 * What a history row/total should show, in seconds. A hand-logged length wins:
 * the stopwatch never ran, so the wall-clock delta would be a lie. `null` means
 * "unknown" and the UI renders an em-dash — never a fabricated 0.
 */
export function sessionDurationSeconds(session: DurationFields): number | null {
  const manual = session.duration_minutes;
  if (typeof manual === "number" && Number.isInteger(manual) && manual > 0) {
    return manual * 60;
  }
  const derived = session.duration_seconds;
  if (typeof derived === "number" && Number.isFinite(derived) && derived > 0) {
    return Math.round(derived);
  }
  return null;
}
