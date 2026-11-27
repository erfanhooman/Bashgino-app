/**
 * Reusable training-plan templates — the coach's library contract.
 *
 * Mirrors `frontend/src/lib/planTemplates.ts` so a plan saved on the phone and a
 * plan saved on the web are byte-identical documents, and an error message the
 * coach sees does not depend on which client they used.
 */
import { toAsciiDigits } from "./jalali";
import {
  CUSTOM_GOAL,
  type ApiWorkoutDay,
  type PlanDayDraft,
  type PlanExerciseDraft,
  type ScheduleMode,
  type WorkoutDayPayload,
  hydrateWorkoutDays,
  serializeWorkoutDays,
} from "./trainingPlan";

export { CUSTOM_GOAL };
export const TEMPLATE_DESCRIPTION_MAX = 2000;
export const TEMPLATE_GOAL_MAX = 128;

/** The goals the product offers as chips before "custom" is needed. */
export const TRAINING_GOALS: string[] = [
  "STRENGTH",
  "HYPERTROPHY",
  "WEIGHT_LOSS",
  "ENDURANCE",
  "MOBILITY",
  "GENERAL_FITNESS",
];

export interface PlanTemplateMetaDraft {
  name: string;
  goal: string;
  customGoal: string;
  description: string;
}

export function emptyTemplateMeta(): PlanTemplateMetaDraft {
  return { name: "", goal: "", customGoal: "", description: "" };
}

/** A stored goal that is not one of the presets becomes the custom value. */
export function hydrateTemplateMeta(source: {
  name?: string;
  goal?: string | null;
  description?: string | null;
}): PlanTemplateMetaDraft {
  const stored = (source.goal ?? "").trim();
  if (stored && !TRAINING_GOALS.includes(stored)) {
    return { name: source.name ?? "", goal: CUSTOM_GOAL, customGoal: stored, description: source.description ?? "" };
  }
  return {
    name: source.name ?? "",
    goal: stored,
    customGoal: "",
    description: source.description ?? "",
  };
}

export function templateGoalValue(meta: PlanTemplateMetaDraft): string {
  return meta.goal === CUSTOM_GOAL ? meta.customGoal.trim() : meta.goal.trim();
}

export interface TemplateMetaValidation {
  name?: string;
  goal?: string;
  description?: string;
  valid: boolean;
}

export function validateTemplateMeta(draft: PlanTemplateMetaDraft): TemplateMetaValidation {
  const errors: { name?: string; goal?: string; description?: string } = {};

  const name = draft.name.trim();
  if (!name) errors.name = "عنوان برنامه را وارد کنید.";
  else if (name.length > 255) errors.name = "عنوان برنامه حداکثر ۲۵۵ کاراکتر است.";

  if (draft.goal === CUSTOM_GOAL) {
    const custom = draft.customGoal.trim();
    if (!custom) {
      errors.goal = "متن هدف دلخواه را بنویسید یا یکی از گزینه‌های آماده را انتخاب کنید.";
    } else if (custom.length > TEMPLATE_GOAL_MAX) {
      errors.goal = "هدف تمرینی حداکثر ۱۲۸ کاراکتر است.";
    }
  } else if (draft.goal.length > TEMPLATE_GOAL_MAX) {
    errors.goal = "هدف تمرینی حداکثر ۱۲۸ کاراکتر است.";
  }

  if (draft.description.trim().length > TEMPLATE_DESCRIPTION_MAX) {
    errors.description = `توضیح برنامه حداکثر ${toAsciiDigits(String(TEMPLATE_DESCRIPTION_MAX))} کاراکتر است.`;
  }

  return { ...errors, valid: Object.keys(errors).length === 0 };
}

export interface PlanTemplatePayload {
  name: string;
  goal: string;
  description: string;
  schedule_mode: ScheduleMode;
  days: WorkoutDayPayload[];
}

/** Draft → API document for a reusable template. */
export function buildTemplatePayload(
  meta: PlanTemplateMetaDraft,
  days: PlanDayDraft[],
  scheduleMode: ScheduleMode = "WEEKLY",
): PlanTemplatePayload {
  return {
    name: meta.name.trim(),
    goal: templateGoalValue(meta),
    description: meta.description.trim(),
    schedule_mode: scheduleMode,
    days: serializeWorkoutDays(days, scheduleMode),
  };
}

export function templateScheduleMode(template?: { schedule_mode?: string | null } | null): ScheduleMode {
  if (template?.schedule_mode === "FLEXIBLE") return "FLEXIBLE";
  return template?.schedule_mode === "EXACT" ? "EXACT" : "WEEKLY";
}

export function hydrateTemplateDays(template: { days?: unknown[] | null }): PlanDayDraft[] {
  return hydrateWorkoutDays((template.days ?? []) as ApiWorkoutDay[]);
}

export function templateExerciseIds(template: { days?: unknown[] | null }): string[] {
  const days = (template.days ?? []) as ApiWorkoutDay[];
  const ids: string[] = [];
  for (const day of days) {
    for (const row of day.exercises ?? []) {
      const value = typeof row.exercise === "object" ? row.exercise?.id : row.exercise;
      if (typeof value === "string" && value) ids.push(value);
    }
  }
  return Array.from(new Set(ids));
}

/** Which trainees a save would add / remove, for the change summary. */
export function assignmentDiff(
  current: string[],
  next: string[],
): { added: string[]; removed: string[] } {
  const currentSet = new Set(current);
  const nextSet = new Set(next);
  return {
    added: next.filter((id) => !currentSet.has(id)),
    removed: current.filter((id) => !nextSet.has(id)),
  };
}

/* ───────────────────────── builder draft autosave (card #44) ───────────────── */

/**
 * Unsaved-editor draft contract, shared with the web workspace.
 *
 * Both clients persist an interrupted edit under the same key namespace
 * (`bashgino_plan_draft_<templateId>`), so a draft written on one client is
 * found by the other. Only plain JSON travels here — day/exercise *draft*
 * shapes, never library objects — and a foreign, expired or corrupt entry is
 * reported as `remove: true` so the caller can delete it without ever throwing
 * into the editor.
 */
export const PLAN_DRAFT_KEY_PREFIX = "bashgino_plan_draft_";
export const PLAN_DRAFT_VERSION = 1 as const;
/** Debounce the editor uses before persisting a change (ms). */
export const PLAN_DRAFT_AUTOSAVE_DELAY_MS = 800;
/** Drafts older than this have rotted away (14 days). */
export const PLAN_DRAFT_TTL_MS = 14 * 24 * 60 * 60 * 1000;

/** The one key builder — web and mobile must never invent parallel keys. */
export function planDraftStorageKey(templateId: string): string {
  return `${PLAN_DRAFT_KEY_PREFIX}${templateId}`;
}

export interface PlanDraftSnapshot {
  v: typeof PLAN_DRAFT_VERSION;
  templateId: string;
  /** ISO timestamp of the last write. */
  savedAt: string;
  days: PlanDayDraft[];
  meta: PlanTemplateMetaDraft;
  scheduleMode: ScheduleMode;
  assignees: string[];
}

export interface PlanDraftReadResult {
  snapshot: PlanDraftSnapshot | null;
  /**
   * The stored entry can never be used by this client (corrupt, foreign,
   * expired, or a schema it does not know) — delete it. A missing entry is
   * `false`: there is nothing to remove.
   */
  remove: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function asString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function asFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function normalizeDraftExercise(value: unknown): PlanExerciseDraft | null {
  if (!isRecord(value)) return null;
  const key = asString(value.key);
  const exerciseId = asString(value.exerciseId);
  const reps = asString(value.reps);
  const sets = asFiniteNumber(value.sets);
  const restSeconds = asFiniteNumber(value.restSeconds);
  if (!key || !exerciseId || reps === null || sets === null || restSeconds === null) return null;
  const repsList = Array.isArray(value.repsList)
    ? value.repsList.filter((item): item is number => typeof item === "number" && Number.isFinite(item))
    : null;
  return {
    key,
    exerciseId,
    name: asString(value.name) ?? "",
    canonicalName: asString(value.canonicalName) ?? "",
    muscleLabels: asStringList(value.muscleLabels),
    equipmentLabels: asStringList(value.equipmentLabels),
    sets,
    reps,
    repsList: repsList && repsList.length > 0 ? repsList : null,
    supersetGroup: asString(value.supersetGroup) || null,
    durationSeconds: asFiniteNumber(value.durationSeconds),
    weightKg: asFiniteNumber(value.weightKg),
    rpe: asFiniteNumber(value.rpe),
    restSeconds,
    tempo: asString(value.tempo) ?? "",
    instructions: asString(value.instructions) ?? "",
  };
}

function normalizeDraftDay(value: unknown): PlanDayDraft | null {
  if (!isRecord(value) || !Array.isArray(value.exercises)) return null;
  const key = asString(value.key);
  if (!key) return null;
  const exercises: PlanExerciseDraft[] = [];
  for (const row of value.exercises) {
    const exercise = normalizeDraftExercise(row);
    if (!exercise) return null;
    exercises.push(exercise);
  }
  const weekday = asFiniteNumber(value.weekday);
  return {
    key,
    name: asString(value.name) ?? "",
    collapsed: value.collapsed === true,
    weekday: weekday !== null && Number.isInteger(weekday) ? weekday : null,
    scheduledDate: asString(value.scheduledDate) || null,
    exercises,
  };
}

function normalizeDraftMeta(value: unknown): PlanTemplateMetaDraft | null {
  if (!isRecord(value)) return null;
  return {
    name: asString(value.name) ?? "",
    goal: asString(value.goal) ?? "",
    customGoal: asString(value.customGoal) ?? "",
    description: asString(value.description) ?? "",
  };
}

/**
 * Read one stored draft. Never throws.
 *
 * Rejections are uniform and final: a corrupt JSON blob, a draft that belongs
 * to another template, a schema version this client does not know, an
 * unparsable `savedAt`, a draft past its TTL, or a payload whose shape would
 * crash the editor — each returns `{ snapshot: null, remove: true }`.
 */
export function readPlanDraftSnapshot(
  raw: string | null | undefined,
  templateId: string,
  now: number = Date.now(),
): PlanDraftReadResult {
  if (!templateId || !raw) return { snapshot: null, remove: false };

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { snapshot: null, remove: true };
  }
  if (!isRecord(parsed)) return { snapshot: null, remove: true };

  // The key is per-template, so a foreign id under it is corruption.
  if (parsed.templateId !== templateId) return { snapshot: null, remove: true };
  // Only the current schema is understood; anything else is not ours to guess.
  if (parsed.v !== PLAN_DRAFT_VERSION) return { snapshot: null, remove: true };

  const savedAt = asString(parsed.savedAt);
  const savedTime = savedAt ? Date.parse(savedAt) : Number.NaN;
  if (!savedAt || Number.isNaN(savedTime)) return { snapshot: null, remove: true };
  if (now - savedTime > PLAN_DRAFT_TTL_MS) return { snapshot: null, remove: true };

  if (!Array.isArray(parsed.days)) return { snapshot: null, remove: true };
  const days: PlanDayDraft[] = [];
  for (const value of parsed.days) {
    const day = normalizeDraftDay(value);
    if (!day) return { snapshot: null, remove: true };
    days.push(day);
  }

  const meta = normalizeDraftMeta(parsed.meta);
  if (!meta) return { snapshot: null, remove: true };

  const scheduleMode: ScheduleMode | null =
    parsed.scheduleMode === "EXACT" ? "EXACT" : parsed.scheduleMode === "WEEKLY" ? "WEEKLY" : null;
  if (!scheduleMode) return { snapshot: null, remove: true };
  if (!Array.isArray(parsed.assignees)) return { snapshot: null, remove: true };

  return {
    snapshot: {
      v: PLAN_DRAFT_VERSION,
      templateId,
      savedAt,
      days,
      meta,
      scheduleMode,
      assignees: parsed.assignees.filter(
        (item): item is string => typeof item === "string" && item.length > 0,
      ),
    },
    remove: false,
  };
}
