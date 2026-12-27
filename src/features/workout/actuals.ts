/**
 * How-much-was-actually-done formatting (card #164) — Android twin of
 * `frontend/src/lib/workoutActuals.ts`.
 *
 * A completed session's set rows carry the real numbers — weight, reps,
 * duration and whether the set was ticked. History and the completed day
 * overview share these helpers so «۴۲٫۵ کیلو × ۱۰ تکرار» reads the same
 * everywhere, in Persian digits.
 */
import { toPersianDigits } from "@bashgino/domain";

/** `42.5` → «۴۲٫۵»; `40` → «۴۰»; empty / ≤0 / not a number → `null`. */
export function formatActualWeight(value: number | string | null | undefined): string | null {
  if (value === null || value === undefined || value === "") return null;
  const numeric = Number(value);
  if (!Number.isFinite(numeric) || numeric <= 0) return null;
  const rounded = Math.round(numeric * 100) / 100;
  const text = Number.isInteger(rounded)
    ? String(rounded)
    : String(rounded).replace(/0+$/, "").replace(/\.$/, "").replace(".", "٫");
  return toPersianDigits(text);
}

export interface ActualSetLike {
  is_completed?: boolean | null;
  actual_reps?: number | null;
  actual_weight_kg?: number | string | null;
  actual_duration_seconds?: number | null;
}

/**
 * One performed set as a short label: «۴۲٫۵ کیلو × ۱۰ تکرار», «۶۰ ثانیه» for
 * a timed set, «انجام نشد» when the trainee left it unticked.
 */
export function formatSessionSetActual(set: ActualSetLike): string {
  if (set.is_completed === false) return "انجام نشد";
  const pieces: string[] = [];
  const weight = formatActualWeight(set.actual_weight_kg);
  if (weight) pieces.push(`${weight} کیلو`);
  if (set.actual_duration_seconds) {
    pieces.push(`${toPersianDigits(set.actual_duration_seconds)} ثانیه`);
  } else if (set.actual_reps !== null && set.actual_reps !== undefined) {
    pieces.push(`${toPersianDigits(set.actual_reps)} تکرار`);
  }
  return pieces.join(" × ") || "انجام شد";
}
