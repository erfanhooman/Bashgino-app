/**
 * Training-plan rules: the write contract for a workout program.
 *
 * Extracted from the web builder (`frontend/src/lib/trainingBuilder.ts`), where
 * these functions are the only thing standing between a coach's form and the
 * API: the server validates the same ranges (`TrainingPlanWriteSerializer`) and
 * rejects unknown exercise ids, so the client check is a courtesy and the
 * payload shape is the contract.
 *
 * Deliberately free of React and of any HTTP client so the Android editor and
 * the web workspace serialize identically.
 */
import { formatJalaliDate, toAsciiDigits, toPersianDigits } from "./jalali";

export const MAX_TRAINING_DAYS = 7;

/**
 * The calendar window the workout hub and the offline pack cover.
 *
 * One constant on purpose: the hub used to ask for 14 days while the pack is
 * built for three weeks, so a session on day 15 existed on the phone but not in
 * the list the trainee could open. The API caps the window at 60 days.
 */
export const PLAN_SCHEDULE_WINDOW_DAYS = 21;

export type ScheduleMode = "WEEKLY" | "FLEXIBLE";
export type SaveMode = "DRAFT" | "ACTIVE";

export const SCHEDULE_MODES: { value: ScheduleMode; label: string; hint: string }[] = [
  {
    value: "WEEKLY",
    label: "روزهای هفته",
    hint: "هر جلسه روی یک روز هفته تکرار می‌شود — هر هفته، بدون پایان.",
  },
  {
    value: "FLEXIBLE",
    label: "برنامه آزاد",
    hint: "بدون روز مشخص؛ ورزشکار هر جلسه را هر وقت بخواهد انجام می‌دهد و می‌تواند تکرار کند.",
  },
];

/** Saturday-first, mirroring `TrainingPlanDay.weekday`. */
export const WEEK_DAY_LABELS = [
  "شنبه",
  "یکشنبه",
  "دوشنبه",
  "سه‌شنبه",
  "چهارشنبه",
  "پنج‌شنبه",
  "جمعه",
] as const;

export const PROGRAM_GOALS: { value: string; label: string }[] = [
  { value: "HYPERTROPHY", label: "افزایش حجم عضلانی" },
  { value: "STRENGTH", label: "افزایش قدرت" },
  { value: "FAT_LOSS", label: "کاهش چربی" },
  { value: "ENDURANCE", label: "افزایش استقامت" },
  { value: "MOBILITY", label: "انعطاف‌پذیری و تحرک" },
  { value: "RECOVERY", label: "بازتوانی" },
  { value: "GENERAL", label: "آمادگی جسمانی عمومی" },
];

export const CUSTOM_GOAL = "__custom__";

export const EXERCISE_LIMITS = {
  sets: { min: 1, max: 50 },
  restSeconds: { min: 0, max: 3600 },
  durationSeconds: { min: 1, max: 3600 },
  weightKg: { min: 0, max: 9999 },
  rpe: { min: 1, max: 10 },
  tempoMaxLength: 16,
  repsMaxLength: 32,
  /** Longest variable-rep scheme the runner renders (matches API max 50). */
  repsListMaxLength: 50,
  /** Matches the API model's `superset_group` max_length=36. */
  supersetGroupMaxLength: 36,
} as const;

/** Mirrors the model defaults (target_sets=3, target_reps="10-12", rest=90). */
export const EXERCISE_DEFAULTS = {
  sets: 3,
  reps: "10-12",
  restSeconds: 90,
} as const;

export interface MuscleInfo {
  id: string;
  canonical_name: string;
  localized_name_fa?: string | null;
  body_part?: string | null;
}

export interface EquipmentInfo {
  id: string;
  canonical_name: string;
  localized_name_fa?: string | null;
}

export interface ExerciseLibraryItem {
  id: string;
  canonical_name: string;
  localized_name?: string | null;
  thumbnail_url?: string | null;
  category?: string | null;
  movement_pattern?: string | null;
  exercise_type?: string | null;
  difficulty?: string | null;
  primary_muscles?: MuscleInfo[];
  equipment?: EquipmentInfo[];
  is_custom?: boolean;
  is_deprecated?: boolean;
}

export interface PlanExerciseDraft {
  key: string;
  exerciseId: string;
  name: string;
  canonicalName: string;
  muscleLabels: string[];
  equipmentLabels: string[];
  sets: number;
  reps: string;
  /**
   * Per-set rep targets for pyramid/variable schemes (e.g. [12, 10, 8]).
   * Null means "uniform": every set uses `reps`.
   */
  repsList: number[] | null;
  /**
   * Superset link: exercises sharing one id run back-to-back. Null = solo.
   * Generated client-side; the API stores it opaque.
   */
  supersetGroup: string | null;
  /** Timed work (plank, jumping jacks…) counts down instead of counting reps. */
  durationSeconds: number | null;
  /** Per-set timed targets (card #169); null = uniform `durationSeconds`. */
  durationList: number[] | null;
  weightKg: number | null;
  rpe: number | null;
  restSeconds: number;
  tempo: string;
  instructions: string;
}

export interface PlanDayDraft {
  key: string;
  name: string;
  collapsed: boolean;
  /** `0 = شنبه … 6 = جمعه`; null = free (flexible plans). */
  weekday: number | null;
  exercises: PlanExerciseDraft[];
}

export interface PlanDraft {
  clientId: string;
  name: string;
  goal: string;
  customGoal: string;
  startDate: string;
  durationWeeks: number;
  scheduleMode: ScheduleMode;
  days: PlanDayDraft[];
}

export interface DayValidation {
  name?: string;
}

export interface ExerciseValidation {
  sets?: string;
  reps?: string;
  durationSeconds?: string;
  weightKg?: string;
  rpe?: string;
  restSeconds?: string;
  tempo?: string;
}

export interface WorkoutValidation {
  form: { days?: string; schedule?: string };
  days: Record<string, DayValidation>;
  exercises: Record<string, ExerciseValidation>;
  issueCount: number;
  valid: boolean;
}

export interface DraftValidation extends WorkoutValidation {
  form: WorkoutValidation["form"] & {
    clientId?: string;
    name?: string;
    goal?: string;
    startDate?: string;
    durationWeeks?: string;
  };
}

let keyCounter = 0;

/** Stable local key for a draft row — never sent to the server. */
export function draftKey(prefix: string): string {
  keyCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${keyCounter}`;
}

/** Fresh client-side superset id (stored opaque by the API). */
export function newSupersetGroup(): string {
  return `ss-${Date.now().toString(36)}-${Math.floor(Math.random() * 1e9).toString(36)}`;
}

/**
 * Parse a variable-rep scheme ("12-10-8", Persian digits included) into a
 * per-set list. A single number or a two-part range ("10-12") is *not* a
 * list — it returns null (uniform reps).
 */
export function parseRepsList(value: string | number[] | null | undefined): number[] | null {
  if (value === null || value === undefined) return null;
  if (Array.isArray(value)) {
    const clean = value.filter(
      (item): item is number => Number.isInteger(item) && item >= 1 && item <= 999,
    );
    return clean.length >= 2 ? clean.slice(0, EXERCISE_LIMITS.repsListMaxLength) : null;
  }
  const ascii = toAsciiDigits(String(value)).replace(/[–—]/g, "-");
  const parts = ascii
    .split(/[-/,\s]+/)
    .map((chunk) => chunk.trim())
    .filter(Boolean);
  if (parts.length < 3) return null;
  const numbers = parts.map(Number);
  if (!numbers.every((item) => Number.isInteger(item) && item >= 1 && item <= 999)) {
    return null;
  }
  return numbers.slice(0, EXERCISE_LIMITS.repsListMaxLength);
}

/**
 * One rep target per set for the runner. A stored list wins (short lists
 * repeat their last value); otherwise every set uses the lower bound of the
 * uniform `reps` ("8-12" → 8), 10 when it is blank.
 */
export function resolveRepsPerSet(
  reps: string,
  repsList: number[] | null | undefined,
  sets: number,
): number[] {
  const count = Math.max(1, Math.min(Math.floor(sets) || 1, EXERCISE_LIMITS.sets.max));
  const clean = (repsList || []).filter(
    (item) => Number.isInteger(item) && item >= 1 && item <= 999,
  );
  if (clean.length > 0) {
    const last = clean[clean.length - 1] as number;
    return Array.from({ length: count }, (_, index) => clean[index] ?? last);
  }
  const ascii = toAsciiDigits(String(reps || ""));
  const match = ascii.match(/\d+/);
  const uniform = match ? Math.max(1, Math.min(parseInt(match[0], 10), 999)) : 10;
  return Array(count).fill(uniform);
}

export function resolveDurationPerSet(
  durationSeconds: number | null | undefined,
  durationList: number[] | null | undefined,
  sets: number,
): number[] {
  const count = Math.max(1, Math.min(Math.floor(sets) || 1, EXERCISE_LIMITS.sets.max));
  const clean = (durationList || []).filter(
    (item) => Number.isInteger(item) && item >= 1 && item <= EXERCISE_LIMITS.durationSeconds.max,
  );
  if (clean.length > 0) {
    const last = clean[clean.length - 1] as number;
    return Array.from({ length: count }, (_, index) => clean[index] ?? last);
  }
  const base = Math.floor(Number(durationSeconds));
  if (Number.isFinite(base) && base >= EXERCISE_LIMITS.durationSeconds.min) {
    return Array(count).fill(Math.min(base, EXERCISE_LIMITS.durationSeconds.max));
  }
  return [];
}

export function applySetCount(exercise: PlanExerciseDraft, nextSets: number): PlanExerciseDraft {
  const raw = Math.floor(Number(nextSets));
  const sets = Math.max(
    EXERCISE_LIMITS.sets.min,
    Math.min(Number.isFinite(raw) ? raw : EXERCISE_LIMITS.sets.min, EXERCISE_LIMITS.sets.max),
  );
  return {
    ...exercise,
    sets,
    repsList: exercise.repsList ? exercise.repsList.slice(0, sets) : null,
    durationList: exercise.durationList ? exercise.durationList.slice(0, sets) : null,
  };
}

export function setRepAt(exercise: PlanExerciseDraft, index: number, value: number): PlanExerciseDraft {
  const current = resolveRepsPerSet(exercise.reps, exercise.repsList, exercise.sets);
  const clean = Math.max(1, Math.min(Math.floor(value) || 1, 999));
  return {
    ...exercise,
    repsList: current.map((item, at) => (at === index ? clean : item)),
  };
}

export function setDurationAt(
  exercise: PlanExerciseDraft,
  index: number,
  value: number,
): PlanExerciseDraft {
  const current = resolveDurationPerSet(
    exercise.durationSeconds ?? 30,
    exercise.durationList,
    exercise.sets,
  );
  const clean = Math.max(
    EXERCISE_LIMITS.durationSeconds.min,
    Math.min(Math.floor(value) || EXERCISE_LIMITS.durationSeconds.min, EXERCISE_LIMITS.durationSeconds.max),
  );
  const next = current.map((item, at) => (at === index ? clean : item));
  return {
    ...exercise,
    durationList: next,
    durationSeconds: exercise.durationSeconds ?? next[0] ?? 30,
  };
}

/** Superset group ids of one day in first-appearance order. */
export function supersetGroupsOf(day: PlanDayDraft): string[] {
  const groups: string[] = [];
  for (const exercise of day.exercises) {
    if (exercise.supersetGroup && !groups.includes(exercise.supersetGroup)) {
      groups.push(exercise.supersetGroup);
    }
  }
  return groups;
}

/**
 * Card #168: a superset is a contiguous block of 2+ exercises; stray single
 * members and scattered group ids are cleared before save and on hydrate, so
 * the mobile builder, the API sanitizer and the runner share one rule.
 */
export function normaliseSupersetGroups(
  exercises: PlanExerciseDraft[],
): PlanExerciseDraft[] {
  const positions = new Map<string, number[]>();
  exercises.forEach((exercise, index) => {
    const group = exercise.supersetGroup?.trim();
    if (!group) return;
    const list = positions.get(group) ?? [];
    list.push(index);
    positions.set(group, list);
  });
  const invalid = new Set<string>();
  positions.forEach((indexes, group) => {
    const contiguous = indexes.every(
      (index, position) => position === 0 || index === (indexes[position - 1] as number) + 1,
    );
    if (indexes.length < 2 || !contiguous) invalid.add(group);
  });
  if (invalid.size === 0) return exercises;
  return exercises.map((exercise) =>
    exercise.supersetGroup && invalid.has(exercise.supersetGroup.trim())
      ? { ...exercise, supersetGroup: null }
      : exercise,
  );
}

/** 1-based position of an exercise inside its superset (A, B, C… display). */
export function supersetPosition(day: PlanDayDraft, group: string, key: string): number {
  const siblings = day.exercises.filter((item) => item.supersetGroup === group);
  const index = siblings.findIndex((item) => item.key === key);
  return index < 0 ? 0 : index + 1;
}

/** Display letter for a 1-based superset position: 1 → A … 26 → Z. */
export function supersetLetter(position: number): string {
  return position > 0 ? String.fromCharCode(64 + Math.min(position, 26)) : "";
}

export function exerciseDisplayName(item: ExerciseLibraryItem): string {
  return item.localized_name || item.canonical_name;
}

export function muscleLabels(item: ExerciseLibraryItem): string[] {
  return (item.primary_muscles ?? [])
    .map((muscle) => muscle.localized_name_fa || muscle.canonical_name)
    .filter(Boolean);
}

export function equipmentLabels(item: ExerciseLibraryItem): string[] {
  return (item.equipment ?? [])
    .map((equipment) => equipment.localized_name_fa || equipment.canonical_name)
    .filter(Boolean);
}

export function createExerciseDraft(item: ExerciseLibraryItem): PlanExerciseDraft {
  return {
    key: draftKey("ex"),
    exerciseId: item.id,
    name: exerciseDisplayName(item),
    canonicalName: item.canonical_name,
    muscleLabels: muscleLabels(item),
    equipmentLabels: equipmentLabels(item),
    sets: EXERCISE_DEFAULTS.sets,
    reps: EXERCISE_DEFAULTS.reps,
    repsList: null,
    supersetGroup: null,
    durationSeconds: null,
    durationList: null,
    weightKg: null,
    rpe: null,
    restSeconds: EXERCISE_DEFAULTS.restSeconds,
    tempo: "",
    instructions: "",
  };
}

/** First weekday nobody uses, so two sessions never share a day. */
export function nextFreeWeekday(days: PlanDayDraft[]): number {
  const used = new Set(
    days
      .map((day) => day.weekday)
      .filter((weekday): weekday is number => typeof weekday === "number")
      .map((weekday) => ((weekday % 7) + 7) % 7),
  );
  for (let index = 0; index < 7; index += 1) {
    if (!used.has(index)) return index;
  }
  return days.length % 7;
}

/**
 * Keep every day consistent with the chosen schedule mode (card #168).
 *
 * FLEXIBLE is dateless: no day carries a weekday. WEEKLY requires each day to
 * own a distinct weekday; missing/duplicate values are filled from the first
 * free weekday, so the editor can never hold an unassigned or clashing day.
 */
export function normaliseScheduleDays(
  days: PlanDayDraft[],
  scheduleMode: ScheduleMode,
): PlanDayDraft[] {
  if (scheduleMode === "FLEXIBLE") {
    return days.map((day, index) => {
      const autoWeekdayName =
        typeof day.weekday === "number" && WEEK_DAY_LABELS[day.weekday] === day.name.trim();
      if (day.weekday === null && !autoWeekdayName) return day;
      return {
        ...day,
        weekday: null,
        ...(autoWeekdayName ? { name: `روز ${index + 1}` } : {}),
      };
    });
  }
  // First pass reserves every valid, distinct weekday already on a day, so
  // filling a missing day never moves an existing assignment.
  const used = new Set<number>();
  const kept = days.map((day) => {
    const weekday = day.weekday;
    if (
      typeof weekday === "number" &&
      Number.isInteger(weekday) &&
      weekday >= 0 &&
      weekday < WEEK_DAY_LABELS.length &&
      !used.has(weekday)
    ) {
      used.add(weekday);
      return weekday;
    }
    return null;
  });
  return days.map((day, index) => {
    let weekday = kept[index] ?? null;
    if (weekday === null) {
      for (let candidate = 0; candidate < WEEK_DAY_LABELS.length; candidate += 1) {
        if (!used.has(candidate)) {
          weekday = candidate;
          used.add(candidate);
          break;
        }
      }
    }
    const resolved = weekday ?? index % WEEK_DAY_LABELS.length;
    return resolved === day.weekday ? day : { ...day, weekday: resolved };
  });
}

export function weekdayLabel(weekday: number | null | undefined): string {
  if (weekday === null || weekday === undefined) return "بدون روز";
  return WEEK_DAY_LABELS[((weekday % 7) + 7) % 7] ?? "بدون روز";
}

export function createDay(days: PlanDayDraft[], scheduleMode: ScheduleMode = "WEEKLY"): PlanDayDraft {
  if (scheduleMode === "FLEXIBLE") {
    // Dateless by default: no weekday — the coach opts in per day.
    return {
      key: draftKey("day"),
      name: `روز ${days.length + 1}`,
      collapsed: false,
      weekday: null,
      exercises: [],
    };
  }
  const weekday = nextFreeWeekday(days);
  return {
    key: draftKey("day"),
    name: WEEK_DAY_LABELS[weekday] ?? "روز تمرینی",
    collapsed: false,
    weekday,
    exercises: [],
  };
}

export function duplicateDay(day: PlanDayDraft, weekday: number | null = day.weekday): PlanDayDraft {
  // Superset links are per-day: remap so the copy's groups never collide
  // with the original day's groups.
  const groupRemap = new Map<string, string>();
  const remappedGroup = (group: string | null): string | null => {
    if (!group) return null;
    let next = groupRemap.get(group);
    if (!next) {
      next = newSupersetGroup();
      groupRemap.set(group, next);
    }
    return next;
  };
  return {
    key: draftKey("day"),
    name: `${day.name} (کپی)`.slice(0, 128),
    collapsed: false,
    weekday,
    exercises: day.exercises.map((exercise) => ({
      ...exercise,
      key: draftKey("ex"),
      muscleLabels: [...exercise.muscleLabels],
      equipmentLabels: [...exercise.equipmentLabels],
      repsList: exercise.repsList ? [...exercise.repsList] : null,
      durationList: exercise.durationList ? [...exercise.durationList] : null,
      supersetGroup: remappedGroup(exercise.supersetGroup),
    })),
  };
}

export function duplicateExercise(exercise: PlanExerciseDraft): PlanExerciseDraft {
  return {
    ...exercise,
    key: draftKey("ex"),
    muscleLabels: [...exercise.muscleLabels],
    equipmentLabels: [...exercise.equipmentLabels],
    repsList: exercise.repsList ? [...exercise.repsList] : null,
    durationList: exercise.durationList ? [...exercise.durationList] : null,
    // A duplicated row starts a life of its own — it never inherits the
    // original's superset link.
    supersetGroup: null,
  };
}

export function daysExerciseCount(days: PlanDayDraft[]): number {
  return days.reduce((total, day) => total + day.exercises.length, 0);
}

/** "8-10" → 9, "12" → 12, unparsable → 10 (the model default). */
export function averageReps(reps: string): number {
  const ascii = toAsciiDigits(String(reps || "")).replace(/[–—]/g, "-");
  const matches = ascii.match(/\d+(\.\d+)?/g);
  if (!matches || matches.length === 0) return 10;
  const numbers = matches.map(Number).filter((value) => Number.isFinite(value));
  if (numbers.length === 0) return 10;
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

/**
 * Rough session length: work at ~3.5s per rep (or the prescribed duration for
 * timed work) + prescribed rest between sets + 45s change-over per exercise.
 * Derived, never stored — the UI labels it as an estimate.
 */
export function estimateDaySeconds(day: PlanDayDraft): number {
  if (day.exercises.length === 0) return 0;
  let seconds = 0;
  for (const exercise of day.exercises) {
    const sets = Number.isFinite(exercise.sets) && exercise.sets > 0 ? exercise.sets : 0;
    if (sets === 0) continue;
    const workPerSet = exercise.durationSeconds
      ? exercise.durationSeconds
      : averageReps(exercise.reps) * 3.5;
    const work = sets * workPerSet;
    const rest = Math.max(sets - 1, 0) * Math.max(exercise.restSeconds || 0, 0);
    seconds += work + rest + 45;
  }
  return Math.round(seconds);
}

export function estimateDayMinutes(day: PlanDayDraft): number {
  const seconds = estimateDaySeconds(day);
  if (seconds === 0) return 0;
  return Math.max(5, Math.round(seconds / 60 / 5) * 5);
}

export function formatMinutes(minutes: number): string {
  if (!minutes) return "—";
  return `${toPersianDigits(minutes)} دقیقه`;
}

export function formatRest(seconds: number): string {
  if (!seconds) return "—";
  if (seconds < 60) return `${toPersianDigits(seconds)} ثانیه`;
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;
  return remainder
    ? `${toPersianDigits(minutes)}:${toPersianDigits(String(remainder).padStart(2, "0"))} دقیقه`
    : `${toPersianDigits(minutes)} دقیقه`;
}

export function formatStartDate(iso: string, locale: "fa" | "en" = "fa"): string {
  if (!iso) return "—";
  return formatJalaliDate(iso, { locale, format: "medium" });
}

export function computeEndDate(startIso: string, weeks: number): string | null {
  if (!startIso || !weeks || weeks < 1) return null;
  const [year, month, day] = startIso.split("-").map(Number);
  if (!year || !month || !day) return null;
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() + weeks * 7 - 1);
  return date.toISOString().slice(0, 10);
}

export function isValidIsoDate(value: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match;
  const date = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day)));
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() === Number(month) - 1 &&
    date.getUTCDate() === Number(day)
  );
}

export function normalizeRepsInput(value: string): string {
  return toAsciiDigits(value)
    .replace(/[–—]/g, "-")
    .replace(/\s+/g, "")
    .slice(0, EXERCISE_LIMITS.repsMaxLength);
}

export function isRepsValueValid(value: string): boolean {
  const normalized = normalizeRepsInput(value);
  if (/^\d{1,3}(-\d{1,3})?$/.test(normalized)) return true;
  if (!/^(\d{1,3}-){2,}\d{1,3}$/.test(normalized)) return false;
  const parts = normalized.split("-").map(Number);
  return parts.length <= EXERCISE_LIMITS.repsListMaxLength && parts.every((item) => item >= 1 && item <= 999);
}

export function validateExerciseDraft(exercise: PlanExerciseDraft): ExerciseValidation {
  const errors: ExerciseValidation = {};
  if (!exercise.exerciseId) {
    errors.reps = "حرکت انتخاب نشده است.";
    return errors;
  }

  if (
    !Number.isInteger(exercise.sets) ||
    exercise.sets < EXERCISE_LIMITS.sets.min ||
    exercise.sets > EXERCISE_LIMITS.sets.max
  ) {
    errors.sets = `تعداد ست باید بین ${toPersianDigits(EXERCISE_LIMITS.sets.min)} تا ${toPersianDigits(EXERCISE_LIMITS.sets.max)} باشد.`;
  }

  if (exercise.durationSeconds !== null) {
    const baseInvalid =
      !Number.isFinite(exercise.durationSeconds) ||
      exercise.durationSeconds < EXERCISE_LIMITS.durationSeconds.min ||
      exercise.durationSeconds > EXERCISE_LIMITS.durationSeconds.max;
    const listInvalid =
      Array.isArray(exercise.durationList) &&
      exercise.durationList.some(
        (item) =>
          !Number.isInteger(item) ||
          item < EXERCISE_LIMITS.durationSeconds.min ||
          item > EXERCISE_LIMITS.durationSeconds.max,
      );
    if (baseInvalid || listInvalid) {
      errors.durationSeconds = `زمان حرکت باید بین ${toPersianDigits(
        EXERCISE_LIMITS.durationSeconds.min,
      )} تا ${toPersianDigits(EXERCISE_LIMITS.durationSeconds.max)} ثانیه باشد.`;
    }
  } else if (
    Array.isArray(exercise.repsList)
      ? exercise.repsList.some((item) => !Number.isInteger(item) || item < 1 || item > 999)
      : !isRepsValueValid(exercise.reps)
  ) {
    // Mirrors the web builder's copy (card #43): a pyramid is a first-class
    // rep scheme, not a malformed range.
    errors.reps = "تکرارها را به صورت عدد، بازه یا هرم وارد کنید؛ مثلاً ۱۰، ۸-۱۲ یا ۱۲-۱۰-۸.";
  }

  if (exercise.weightKg !== null) {
    if (
      !Number.isFinite(exercise.weightKg) ||
      exercise.weightKg < EXERCISE_LIMITS.weightKg.min ||
      exercise.weightKg > EXERCISE_LIMITS.weightKg.max
    ) {
      errors.weightKg = `وزنه باید بین ۰ تا ${toPersianDigits(EXERCISE_LIMITS.weightKg.max)} کیلوگرم باشد.`;
    }
  }

  if (exercise.rpe !== null) {
    if (
      !Number.isFinite(exercise.rpe) ||
      exercise.rpe < EXERCISE_LIMITS.rpe.min ||
      exercise.rpe > EXERCISE_LIMITS.rpe.max
    ) {
      errors.rpe = "RPE باید عددی بین ۱ تا ۱۰ باشد.";
    }
  }

  if (
    !Number.isInteger(exercise.restSeconds) ||
    exercise.restSeconds < EXERCISE_LIMITS.restSeconds.min ||
    exercise.restSeconds > EXERCISE_LIMITS.restSeconds.max
  ) {
    errors.restSeconds = "استراحت باید بین ۰ تا ۳۶۰۰ ثانیه باشد.";
  }

  if (exercise.tempo.length > EXERCISE_LIMITS.tempoMaxLength) {
    errors.tempo = `تِمپو حداکثر ${toPersianDigits(EXERCISE_LIMITS.tempoMaxLength)} کاراکتر است.`;
  }

  return errors;
}

/**
 * Validate the workout workspace.
 *
 * `requireContent` separates "save" from "assign": a reusable plan may be stored
 * while it is still being built, but it can never be assigned until it has at
 * least one day and one exercise.
 */
export function validateWorkoutDays(
  days: PlanDayDraft[],
  options: { requireContent?: boolean; scheduleMode?: ScheduleMode } = {},
): WorkoutValidation {
  const scheduleMode = options.scheduleMode || "WEEKLY";
  const form: WorkoutValidation["form"] = {};
  const dayErrors: Record<string, DayValidation> = {};
  const exerciseErrors: Record<string, ExerciseValidation> = {};
  let issueCount = 0;

  if (days.length > MAX_TRAINING_DAYS) {
    form.days = `یک برنامه هفتگی حداکثر ${toPersianDigits(MAX_TRAINING_DAYS)} روز تمرینی دارد.`;
    issueCount += 1;
  }

  if (options.requireContent) {
    if (days.length === 0) {
      form.days = "برای ذخیره و تخصیص، حداقل یک روز تمرینی اضافه کنید.";
      issueCount += 1;
    } else if (daysExerciseCount(days) === 0) {
      form.days = "برای ذخیره و تخصیص، حداقل یک حرکت به روزهای تمرینی اضافه کنید.";
      issueCount += 1;
    }
  }

  // Calendar integrity across the whole plan. Flexible plans have none: every
  // day is dateless. Weekly plans require one distinct weekday per day before
  // the auto-save can write.
  if (scheduleMode === "WEEKLY") {
    const seenWeekdays = new Map<number, string>();
    for (const day of days) {
      const label = day.name.trim() || "روز تمرینی";
      const weekday = day.weekday;
      if (
        typeof weekday !== "number" ||
        !Number.isInteger(weekday) ||
        weekday < 0 ||
        weekday >= WEEK_DAY_LABELS.length
      ) {
        form.schedule = `«${label}» باید به یک روز هفته اختصاص پیدا کند.`;
        issueCount += 1;
        break;
      }
      const clash = seenWeekdays.get(weekday);
      if (clash) {
        form.schedule = `«${label}» و «${clash}» هر دو روی ${weekdayLabel(weekday)} تنظیم شده‌اند؛ هر روز هفته فقط یک جلسه دارد.`;
        issueCount += 1;
        break;
      }
      seenWeekdays.set(weekday, label);
    }
  }

  for (const day of days) {
    const errors: DayValidation = {};
    const dayName = day.name.trim();
    if (!dayName) {
      errors.name = "نام روز تمرینی را وارد کنید.";
    } else if (dayName.length > 128) {
      errors.name = "نام روز تمرینی حداکثر ۱۲۸ کاراکتر است.";
    }
    if (Object.keys(errors).length > 0) {
      dayErrors[day.key] = errors;
      issueCount += Object.keys(errors).length;
    }

    for (const exercise of day.exercises) {
      const rowErrors = validateExerciseDraft(exercise);
      if (Object.keys(rowErrors).length > 0) {
        exerciseErrors[exercise.key] = rowErrors;
        issueCount += Object.keys(rowErrors).length;
      }
    }
  }

  return { form, days: dayErrors, exercises: exerciseErrors, issueCount, valid: issueCount === 0 };
}

export function validateDraft(draft: PlanDraft, mode: SaveMode = "ACTIVE"): DraftValidation {
  const workout = validateWorkoutDays(draft.days, {
    requireContent: mode === "ACTIVE",
    scheduleMode: draft.scheduleMode,
  });
  const form: DraftValidation["form"] = { ...workout.form };
  let issueCount = workout.issueCount;

  if (!draft.clientId) {
    form.clientId = "ورزشکار هدف را انتخاب کنید.";
    issueCount += 1;
  }

  const trimmedName = draft.name.trim();
  if (!trimmedName) {
    if (mode === "ACTIVE") {
      form.name = "عنوان برنامه را وارد کنید.";
      issueCount += 1;
    }
  } else if (trimmedName.length > 255) {
    form.name = "عنوان برنامه حداکثر ۲۵۵ کاراکتر است.";
    issueCount += 1;
  }

  if (draft.goal === CUSTOM_GOAL) {
    const custom = draft.customGoal.trim();
    if (!custom && mode === "ACTIVE") {
      form.goal = "هدف تمرینی دوره را بنویسید یا یکی از گزینه‌های آماده را انتخاب کنید.";
      issueCount += 1;
    } else if (custom.length > 128) {
      form.goal = "هدف تمرینی حداکثر ۱۲۸ کاراکتر است.";
      issueCount += 1;
    }
  } else if (draft.goal.length > 128) {
    form.goal = "هدف تمرینی حداکثر ۱۲۸ کاراکتر است.";
    issueCount += 1;
  }

  if (draft.startDate && !isValidIsoDate(draft.startDate)) {
    form.startDate = "تاریخ شروع معتبر نیست.";
    issueCount += 1;
  }

  if (
    !Number.isInteger(draft.durationWeeks) ||
    draft.durationWeeks < 1 ||
    draft.durationWeeks > 52
  ) {
    form.durationWeeks = "مدت برنامه باید بین ۱ تا ۵۲ هفته باشد.";
    issueCount += 1;
  }

  return { ...workout, form, issueCount, valid: issueCount === 0 };
}

// ── API contract ────────────────────────────────────────────────────────────

export interface WorkoutExercisePayload {
  exercise: string;
  order_index: number;
  target_sets: number;
  target_reps: string;
  /** Per-set pyramid targets, e.g. [12, 10, 8]; null = uniform `target_reps`. */
  target_reps_list: number[] | null;
  /** Opaque superset link shared by back-to-back rows; null = solo. */
  superset_group: string | null;
  target_duration_seconds: number | null;
  target_duration_list: number[] | null;
  target_weight_kg: number | null;
  target_rpe: number | null;
  rest_interval_seconds: number;
  tempo: string;
  coach_instructions: string;
}

export interface WorkoutDayPayload {
  day_number: number;
  name: string;
  order_index: number;
  /** `0 = شنبه … 6 = جمعه`, null = free day (flexible plans only). */
  weekday: number | null;
  exercises: WorkoutExercisePayload[];
}

export interface PlanPayload {
  client_profile: string;
  name: string;
  goal: string;
  start_date?: string;
  end_date: string | null;
  schedule_mode: ScheduleMode;
  status: SaveMode;
  days: WorkoutDayPayload[];
}

/**
 * Serialize the workspace into the API write contract.
 *
 * `day_number`/`order_index` are derived from array position so the cycle stays
 * contiguous (1..7) after any reorder, duplicate or delete. The weekday is the
 * one the coach pinned with the day's chips (falling back to the position the
 * model always implied); flexible plans send null when the day is free.
 */
export function serializeWorkoutDays(
  days: PlanDayDraft[],
  scheduleMode: ScheduleMode = "WEEKLY",
): WorkoutDayPayload[] {
  return days.map((day, dayIndex) => {
    const exercises = normaliseSupersetGroups(day.exercises);
    return {
    day_number: dayIndex + 1,
    name: day.name.trim() || `روز ${dayIndex + 1}`,
    order_index: dayIndex + 1,
    // Card #168: flexible plans are dateless (weekday always null); weekly
    // plans keep the coach's weekday and fall back to the positional slot.
    weekday:
      scheduleMode === "FLEXIBLE"
        ? null
        : typeof day.weekday === "number" && day.weekday >= 0 && day.weekday <= 6
          ? day.weekday
          : dayIndex % 7,
    exercises: exercises.map((exercise, exerciseIndex) => ({
      exercise: exercise.exerciseId,
      order_index: exerciseIndex + 1,
      target_sets: exercise.sets,
      target_reps: isRepsValueValid(exercise.reps)
        ? normalizeRepsInput(exercise.reps)
        : EXERCISE_DEFAULTS.reps,
      // An explicit per-set scheme wins; otherwise a pyramid typed in the reps
      // box ("12-10-8") is adopted. The API derives the same list server-side,
      // and a two-part range ("10-12") stays uniform — never send `[]`.
      target_reps_list: exercise.repsList?.length
        ? exercise.repsList.slice(0, exercise.sets)
        : parseRepsList(normalizeRepsInput(exercise.reps)),
      // Opaque client id; the API stores it verbatim (truncated to its own
      // max length so the payload can never be rejected for length).
      superset_group: exercise.supersetGroup
        ? exercise.supersetGroup.slice(0, EXERCISE_LIMITS.supersetGroupMaxLength)
        : null,
      target_duration_seconds:
        exercise.durationSeconds !== null
          ? (exercise.durationList?.[0] ?? exercise.durationSeconds)
          : null,
      target_duration_list:
        exercise.durationSeconds !== null && exercise.durationList?.length
          ? exercise.durationList.slice(0, exercise.sets)
          : null,
      target_weight_kg: exercise.weightKg,
      target_rpe: exercise.rpe,
      rest_interval_seconds: exercise.restSeconds,
      tempo: exercise.tempo.trim(),
      coach_instructions: exercise.instructions.trim(),
    })),
    };
  });
}

export function serializePlanDraft(draft: PlanDraft, mode: SaveMode): PlanPayload {
  const goal = draft.goal === CUSTOM_GOAL ? draft.customGoal.trim() : draft.goal;

  return {
    client_profile: draft.clientId,
    name: draft.name.trim(),
    goal,
    start_date: draft.startDate || undefined,
    end_date: computeEndDate(draft.startDate, draft.durationWeeks),
    // Two modes only: the repeating weekday cycle or the free-order program.
    schedule_mode: draft.scheduleMode,
    status: mode,
    days: serializeWorkoutDays(draft.days, draft.scheduleMode),
  };
}

export interface ApiWorkoutExercise {
  id?: string;
  exercise: string | { id: string; canonical_name?: string; localized_name?: string };
  exercise_name?: string;
  order_index: number;
  target_sets: number;
  target_reps: string;
  /** Explicit per-set pyramid targets; absent/null = uniform `target_reps`. */
  target_reps_list?: number[] | null;
  /** Server-resolved one-target-per-set list; the runner seeds every set from it. */
  target_reps_per_set?: number[] | null;
  /** Opaque superset link; absent/null on legacy rows. */
  superset_group?: string | null;
  target_duration_seconds?: number | null;
  target_duration_list?: number[] | null;
  target_duration_per_set?: number[] | null;
  target_weight_kg?: number | null;
  target_rpe?: number | null;
  rest_interval_seconds: number;
  tempo?: string;
  coach_instructions?: string;
}

export interface ApiWorkoutDay {
  id?: string;
  day_number: number;
  name: string;
  order_index: number;
  weekday?: number | null;
  exercises: ApiWorkoutExercise[];
}

/**
 * Read a stored day back into an editable draft.
 *
 * Tolerates the payload differences the API has carried over time: `exercise`
 * may be an id or an expanded object, and instructions may be newline-joined.
 */
export function hydrateWorkoutDays(
  apiDays: ApiWorkoutDay[],
  scheduleMode: ScheduleMode = "WEEKLY",
): PlanDayDraft[] {
  return [...(apiDays ?? [])]
    .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
    .map((day, dayIndex) => ({
      key: draftKey("day"),
      name: day.name || `روز ${dayIndex + 1}`,
      collapsed: true,
      weekday:
        scheduleMode === "FLEXIBLE"
          ? null
          : typeof day.weekday === "number"
            ? ((day.weekday % 7) + 7) % 7
            : dayIndex % WEEK_DAY_LABELS.length,
      exercises: normaliseSupersetGroups([...(day.exercises ?? [])]
        .sort((a, b) => (a.order_index ?? 0) - (b.order_index ?? 0))
        .map((row) => {
          const expanded = typeof row.exercise === "object" ? row.exercise : null;
          const id = expanded?.id ?? String(row.exercise ?? "");
          const canonical = expanded?.canonical_name ?? row.exercise_name ?? "حرکت";
          return {
            key: draftKey("ex"),
            exerciseId: id,
            name: expanded?.localized_name || canonical,
            canonicalName: canonical,
            muscleLabels: [],
            equipmentLabels: [],
            sets: row.target_sets ?? EXERCISE_DEFAULTS.sets,
            reps: row.target_reps ?? EXERCISE_DEFAULTS.reps,
            durationSeconds: row.target_duration_seconds ?? null,
            durationList: Array.isArray(row.target_duration_list)
              ? [...row.target_duration_list]
              : null,
            weightKg: row.target_weight_kg ?? null,
            rpe: row.target_rpe ?? null,
            restSeconds: row.rest_interval_seconds ?? EXERCISE_DEFAULTS.restSeconds,
            tempo: row.tempo ?? "",
            instructions: row.coach_instructions ?? "",
            // Stored lists win; legacy rows (no key) re-derive a pyramid from
            // the reps text, exactly as the web hydrator does. `parseRepsList`
            // returns null for a range/garbage, so the editor opens uniform.
            repsList: Array.isArray(row.target_reps_list)
              ? [...row.target_reps_list]
              : parseRepsList(row.target_reps ?? ""),
            // Legacy rows have no field at all; both they and an explicit null
            // open as a solo exercise. The id is opaque — never invent one.
            supersetGroup:
              typeof row.superset_group === "string" && row.superset_group
                ? row.superset_group.slice(0, EXERCISE_LIMITS.supersetGroupMaxLength)
                : null,
          } satisfies PlanExerciseDraft;
        })),
    }));
}

export function goalLabel(goal: string, customGoal = ""): string {
  if (!goal) return "—";
  if (goal === CUSTOM_GOAL) return customGoal || "هدف اختصاصی";
  return PROGRAM_GOALS.find((entry) => entry.value === goal)?.label ?? goal;
}

/** First field error inside a DRF error body, for an inline banner. */
export function firstApiFieldError(err: unknown): string | null {
  if (!err || typeof err !== "object") return null;
  const body = err as Record<string, unknown>;
  const fieldErrors = body.field_errors;
  if (fieldErrors && typeof fieldErrors === "object") {
    for (const value of Object.values(fieldErrors as Record<string, unknown>)) {
      if (typeof value === "string" && value) return value;
      if (Array.isArray(value) && typeof value[0] === "string") return value[0];
      if (value && typeof value === "object") {
        const fa = (value as { fa?: string }).fa;
        if (fa) return fa;
      }
    }
  }
  return null;
}
