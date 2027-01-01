import { router, useLocalSearchParams } from "expo-router";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  HelpCircle,
  Link2,
  Play,
  Zap,
} from "lucide-react-native";
import { useCallback, useMemo, useState } from "react";
import { Pressable, TextInput, View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { OfflineStatusLine } from "@/components/offline/OfflineStatus";
import { Button, IconButton } from "@/components/ui/button";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Dialog, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, MetaChip } from "@/components/ui/surface";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { formatActualWeight } from "@/features/workout/actuals";
import { DurationField } from "@/features/workout/DurationField";
import { ExerciseGuideSheet } from "@/features/workout/ExerciseGuideSheet";
import {
  useWorkoutAttempt,
  type WorkoutAttemptController,
} from "@/features/workout/useWorkoutAttempt";
import {
  MANUAL_DURATION_RANGE_MESSAGE,
  manualDurationError,
  type ManualDuration,
} from "@/features/workout/manualDuration";
import {
  draftSetKey,
  type DraftSet,
  type WorkoutDraft,
} from "@/features/workout/workoutDraft";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useOfflineWorkoutDay, usePendingWorkout } from "@/hooks/useOfflineWorkout";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { ApiError } from "@/services/api/client";
import { completeWorkout } from "@/services/api/endpoints";
import { OFFLINE_SAVE_MESSAGE } from "@/services/offline/copy";
import { isOnlineNow } from "@/services/offline/network";
import { enqueueWorkoutSubmission } from "@/services/offline/outbox";
import { qk, queryClient } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import {
  formatJalaliDate,
  toPersianDigits,
  durationTargetForSet,
  type FlowExercise,
} from "@bashgino/domain";
import type {
  CompleteWorkoutPayload,
  TrainingPlanDay as ApiPlanDay,
  WorkoutDayDetail,
} from "@bashgino/types";

/** Set bounds mirror the API's 1..50 cap. */
function setCountOf(exercise: ApiPlanDay["exercises"][number]): number {
  return Math.max(1, Math.min(exercise.target_sets || 1, 50));
}


/** Card #168 — contiguous superset blocks and their round/label metadata. */
type DayRow = ApiPlanDay["exercises"][number];
interface SupersetBlock {
  kind: "solo" | "superset";
  group?: string;
  label?: string;
  indexes: number[];
}
function buildSupersetBlocks(rows: DayRow[]): SupersetBlock[] {
  const blocks: SupersetBlock[] = [];
  let groupCount = 0;
  let index = 0;
  while (index < rows.length) {
    const group = rows[index]?.superset_group?.trim() || null;
    if (!group) {
      blocks.push({ kind: "solo", indexes: [index] });
      index += 1;
      continue;
    }
    let end = index + 1;
    while (end < rows.length && (rows[end]?.superset_group?.trim() || null) === group) end += 1;
    const indexes = Array.from({ length: end - index }, (_, offset) => index + offset);
    if (indexes.length >= 2) {
      groupCount += 1;
      blocks.push({
        kind: "superset",
        group,
        label: `سوپرست ${toPersianDigits(groupCount)}`,
        indexes,
      });
    } else {
      blocks.push({ kind: "solo", indexes: [index] });
    }
    index = end;
  }
  return blocks;
}
function supersetBadgeFor(
  rows: DayRow[],
  exerciseIndex: number,
): { label: string; letter: string } | null {
  for (const block of buildSupersetBlocks(rows)) {
    if (block.kind !== "superset") continue;
    const position = block.indexes.indexOf(exerciseIndex);
    if (position >= 0) {
      return { label: block.label as string, letter: String.fromCharCode(65 + position) };
    }
  }
  return null;
}
function maxSetsForRows(rows: DayRow[], indexes: number[]): number {
  return indexes.reduce((max, index) => Math.max(max, setCountOf(rows[index] as DayRow)), 1);
}

function repsDefaultForSet(
  exercise: ApiPlanDay["exercises"][number],
  setNumber: number,
): number {
  const perSet = Array.isArray(exercise.target_reps_per_set)
    ? exercise.target_reps_per_set.filter(
        (item) => Number.isInteger(item) && item >= 1 && item <= 999,
      )
    : [];
  if (perSet.length > 0) {
    return perSet[Math.min(setNumber - 1, perSet.length - 1)] as number;
  }
  const match = String(exercise.target_reps ?? "").match(/\d+/);
  return match ? Number(match[0]) : 10;
}

/**
 * Rep prescription for a checklist row (card #43): a per-set scheme reads as
 * its list («۱۲ · ۱۰ · ۸ تکرار», LTR-isolated so it never reorders in RTL),
 * a uniform row as the stored range, a timed row as seconds.
 */
function repsMetaLabel(exercise: ApiPlanDay["exercises"][number]): string {
  if (exercise.target_duration_seconds) {
    const perSet = Array.isArray(exercise.target_duration_per_set)
      ? exercise.target_duration_per_set.filter(
          (item) => Number.isInteger(item) && item >= 1 && item <= 3600,
        )
      : [];
    if (perSet.length > 0) {
      return `${ltrIsolate(perSet.map((item) => toPersianDigits(item)).join(" · "))} ثانیه`;
    }
    return `${toPersianDigits(exercise.target_duration_seconds)} ثانیه`;
  }
  const perSet = Array.isArray(exercise.target_reps_per_set)
    ? exercise.target_reps_per_set.filter(
        (item) => Number.isInteger(item) && item >= 1 && item <= 999,
      )
    : [];
  if (perSet.length > 0) {
    return `${ltrIsolate(perSet.map((item) => toPersianDigits(item)).join(" · "))} تکرار`;
  }
  return `${toPersianDigits(String(exercise.target_reps ?? "").trim())} تکرار`;
}

function weightFor(exercise: ApiPlanDay["exercises"][number]): number | null {
  const raw = exercise.target_weight_kg ?? exercise.previous_actual_weight_kg ?? null;
  if (raw === null || raw === undefined) return null;
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

interface SetOverride {
  weightKg: number | null;
  reps: number | null;
  completedAt: string | null;
  /** Recorded seconds of a timed set (completed-session seed, card #164). */
  durationSeconds?: number | null;
}

/**
 * What was actually performed for one done set (card #164): «۴۲٫۵ کیلو × ۱۰»
 * or «۶۰ ثانیه» for a timed set. `null` when the set carries no recorded
 * numbers (legacy rows) so the chip falls back to the plain tick.
 */
function actualSetLabel(
  exercise: ApiPlanDay["exercises"][number],
  override: SetOverride | undefined,
  done: boolean,
): string | null {
  if (!done || !override) return null;
  const weight = formatActualWeight(override.weightKg);
  if (exercise.target_duration_seconds) {
    const seconds = override.durationSeconds ?? exercise.target_duration_seconds;
    return weight
      ? `${weight} کیلو × ${toPersianDigits(seconds)} ثانیه`
      : `${toPersianDigits(seconds)} ثانیه`;
  }
  const reps = override.reps;
  if (weight && reps !== null && reps !== undefined) {
    return `${weight} کیلو × ${toPersianDigits(reps)}`;
  }
  if (reps !== null && reps !== undefined) return `${toPersianDigits(reps)} تکرار`;
  return weight ? `${weight} کیلو` : null;
}

/**
 * Workout day overview — the execution state machine's control screen (card #161).
 *
 * pending (no draft) → in_progress (first completed set or edited weight/reps/
 * duration) → completed (only «اتمام تمرین» through the completion endpoint).
 */
export default function WorkoutDayScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const params = useLocalSearchParams<{ dayId: string; date?: string }>();
  const dayId = params.dayId;
  const date = params.date;
  const query = useOfflineWorkoutDay(orgId, dayId, date);
  const exerciseIds = (query.data?.day.exercises ?? []).map((exercise) => exercise.exercise);
  const catalogue = useExerciseCatalogueSlice(exerciseIds);

  const detail = query.data;
  const day = detail?.day;
  const waitingForPack = !detail && !query.isError && !query.packLoaded;

  const rows = useMemo(
    () => (day?.exercises ?? []).slice().sort((a, b) => a.order_index - b.order_index),
    [day],
  );
  const names = useMemo(
    () => ({ ...(query.pack?.catalogue.names ?? {}), ...(catalogue.data?.names ?? {}) }),
    [query.pack, catalogue.data],
  );
  const images = useMemo(
    () => ({ ...(query.pack?.catalogue.images ?? {}), ...(catalogue.data?.images ?? {}) }),
    [query.pack, catalogue.data],
  );

  const flowExercises = useMemo<FlowExercise[]>(
    () =>
      rows.map((exercise) => ({
        exerciseId: exercise.exercise,
        name: names[exercise.exercise] ?? exercise.exercise_name,
        canonicalName: exercise.exercise_name,
        frames: images[exercise.exercise] ? [images[exercise.exercise] as string] : [],
        targetSets: exercise.target_sets,
        reps: exercise.target_reps,
        repsPerSet: Array.isArray(exercise.target_reps_per_set)
          ? [...exercise.target_reps_per_set]
          : null,
        supersetGroup: exercise.superset_group ?? null,
        durationSeconds: exercise.target_duration_seconds ?? null,
        durationPerSet: Array.isArray(exercise.target_duration_per_set)
          ? [...exercise.target_duration_per_set]
          : null,
        restSeconds: exercise.rest_interval_seconds ?? 0,
        instructions: exercise.coach_instructions ?? "",
        weightKg: exercise.target_weight_kg ?? null,
        previousWeightKg: exercise.previous_actual_weight_kg ?? null,
      })),
    [rows, names, images],
  );

  if (query.isLoading || waitingForPack) {
    return (
      <AppScreen showHeader={false}>
        <SkeletonCard rows={4} />
      </AppScreen>
    );
  }

  if (!day || !detail) {
    return (
      <AppScreen showHeader={false}>
        <OfflineStatusLine pack={query.pack} stale={query.packStale} usingPack />
        <ErrorState message="این جلسه بارگذاری نشد." onRetry={() => void query.refetch()} />
        <Button label="بازگشت" variant="secondary" onPress={() => router.back()} />
      </AppScreen>
    );
  }

  return (
    <WorkoutDayGate
      orgId={orgId as string}
      dayId={dayId}
      date={detail.date ?? date ?? ""}
      detail={detail}
      rows={rows}
      flowExercises={flowExercises}
      names={names}
      query={query}
    />
  );
}

/**
 * Resolves the live draft (server copy + AsyncStorage backup) before mounting
 * the overview body, so its state initializers seed from real progress once —
 * no seeding effect, no cascading render.
 */
function WorkoutDayGate({
  orgId,
  dayId,
  date,
  detail,
  rows,
  flowExercises,
  names,
  query,
}: {
  orgId: string;
  dayId: string;
  date: string;
  detail: WorkoutDayDetail;
  rows: ApiPlanDay["exercises"];
  flowExercises: FlowExercise[];
  names: Record<string, string>;
  query: ReturnType<typeof useOfflineWorkoutDay>;
}) {
  const attempt = useWorkoutAttempt({
    orgId,
    dayId: detail.day.id,
    date,
    planDayId: detail.day.id,
    serverSession: detail.session,
    ready: true,
    exercises: flowExercises,
  });

  if (attempt.hydrating) {
    return (
      <AppScreen showHeader={false}>
        <SkeletonCard rows={3} />
      </AppScreen>
    );
  }

  return (
    <WorkoutDayBody
      orgId={orgId}
      dayId={dayId}
      date={date}
      detail={detail}
      rows={rows}
      flowExercises={flowExercises}
      names={names}
      query={query}
      attempt={attempt}
      initialDraft={attempt.draft}
    />
  );
}

interface OverviewSeed {
  doneKeys: Record<string, true>;
  overrides: Record<string, SetOverride>;
  duration: ManualDuration;
  notes: string;
}

function seedFromDraft(
  draft: WorkoutDraft | null,
  rows: ApiPlanDay["exercises"],
  session: WorkoutDayDetail["session"] = null,
): OverviewSeed {
  const doneKeys: Record<string, true> = {};
  const overrides: Record<string, SetOverride> = {};
  if (draft) {
    for (const set of draft.sets) {
      const exerciseIndex = rows.findIndex((row) => row.exercise === set.exerciseId);
      if (exerciseIndex < 0) continue;
      const row = rows[exerciseIndex] as ApiPlanDay["exercises"][number];
      if (set.setIndex < 1 || set.setIndex > setCountOf(row)) continue;
      overrides[draftSetKey(set.exerciseId, set.setIndex)] = {
        weightKg: set.weightKg,
        reps: set.reps,
        completedAt: set.completedAt,
      };
      if (set.completed) doneKeys[`${exerciseIndex}:${set.setIndex}`] = true;
    }
    return {
      doneKeys,
      overrides,
      duration: draft.optionalManualDurationMin ?? null,
      notes: draft.notes || "",
    };
  }
  // A COMPLETED session has no draft: its recorded sets are the source of
  // truth (card #164) — otherwise the finished overview resets to «۰ از N».
  if (session && session.status === "COMPLETED") {
    for (const set of session.sets ?? []) {
      const exerciseIndex = rows.findIndex((row) => row.exercise === set.exercise);
      if (exerciseIndex < 0) continue;
      const row = rows[exerciseIndex] as ApiPlanDay["exercises"][number];
      if (set.set_number < 1 || set.set_number > setCountOf(row)) continue;
      const weight = Number(set.actual_weight_kg);
      overrides[draftSetKey(set.exercise, set.set_number)] = {
        weightKg:
          set.actual_weight_kg !== null &&
          set.actual_weight_kg !== undefined &&
          Number.isFinite(weight)
            ? weight
            : null,
        reps: set.actual_reps ?? null,
        completedAt: null,
        durationSeconds: set.actual_duration_seconds ?? null,
      };
      if (set.is_completed) doneKeys[`${exerciseIndex}:${set.set_number}`] = true;
    }
    return {
      doneKeys,
      overrides,
      duration: session.duration_minutes ?? null,
      notes: session.client_notes || "",
    };
  }
  return { doneKeys, overrides, duration: null, notes: "" };
}

function WorkoutDayBody({
  orgId,
  dayId,
  date,
  detail,
  rows,
  flowExercises,
  names,
  query,
  attempt,
  initialDraft,
}: {
  orgId: string;
  dayId: string;
  date: string;
  detail: WorkoutDayDetail;
  rows: ApiPlanDay["exercises"];
  flowExercises: FlowExercise[];
  names: Record<string, string>;
  query: ReturnType<typeof useOfflineWorkoutDay>;
  attempt: WorkoutAttemptController;
  initialDraft: WorkoutDraft | null;
}) {
  const theme = useTheme();
  const { show } = useSnackbar();
  const online = useOnlineStatus();
  const day = detail.day;
  const queued = usePendingWorkout(orgId, dayId);
  const status = attempt.status;

  const [seed] = useState<OverviewSeed>(() => seedFromDraft(initialDraft, rows, detail.session));
  const [doneKeys, setDoneKeys] = useState<Record<string, true>>(seed.doneKeys);
  const [overrides, setOverrides] = useState<Record<string, SetOverride>>(seed.overrides);
  const [durationMinutes, setDurationMinutes] = useState<ManualDuration>(seed.duration);
  const [notes, setNotes] = useState(seed.notes);
  const [guideIndex, setGuideIndex] = useState<number | null>(null);
  const [exitOpen, setExitOpen] = useState(false);
  const [finishOpen, setFinishOpen] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [buffered, setBuffered] = useState(false);

  const totalSets = useMemo(
    () => rows.reduce((total, row) => total + setCountOf(row), 0),
    [rows],
  );
  const completedSetCount = Object.keys(doneKeys).length;
  const remainingSets = Math.max(0, totalSets - completedSetCount);
  const allDone = totalSets > 0 && completedSetCount >= totalSets;
  const completedExercises = useMemo(
    () =>
      rows.reduce((count, row, exerciseIndex) => {
        const total = setCountOf(row);
        let done = 0;
        for (let setNumber = 1; setNumber <= total; setNumber += 1) {
          if (doneKeys[`${exerciseIndex}:${setNumber}`]) done += 1;
        }
        return count + (total > 0 && done === total ? 1 : 0);
      }, 0),
    [rows, doneKeys],
  );
  const progressPct = totalSets > 0 ? Math.round((completedSetCount / totalSets) * 100) : 0;

  const exerciseName = useCallback(
    (exercise: ApiPlanDay["exercises"][number]) =>
      names[exercise.exercise] ?? exercise.exercise_name,
    [names],
  );

  const buildDraftSets = useCallback(
    (
      keys: Record<string, true>,
      values: Record<string, SetOverride>,
      includeUncompletedOverrides: boolean,
    ): DraftSet[] => {
      const out: DraftSet[] = [];
      rows.forEach((row, exerciseIndex) => {
        const total = setCountOf(row);
        for (let setNumber = 1; setNumber <= total; setNumber += 1) {
          const completed = Boolean(keys[`${exerciseIndex}:${setNumber}`]);
          const override = values[draftSetKey(row.exercise, setNumber)];
          if (!completed && !(includeUncompletedOverrides && override)) continue;
          out.push({
            exerciseId: row.exercise,
            setIndex: setNumber,
            weightKg: override ? override.weightKg : weightFor(row),
            reps: override ? override.reps : repsDefaultForSet(row, setNumber),
            completed,
            completedAt: completed ? (override?.completedAt ?? null) : null,
          });
        }
      });
      return out;
    },
    [rows],
  );

  const toggleSet = (exerciseIndex: number, setNumber: number) => {
    if (status === "completed") return;
    const row = rows[exerciseIndex];
    if (!row) return;
    const key = `${exerciseIndex}:${setNumber}`;
    const wasDone = Boolean(doneKeys[key]);
    const nextKeys = { ...doneKeys };
    if (wasDone) delete nextKeys[key];
    else nextKeys[key] = true;

    const valueKey = draftSetKey(row.exercise, setNumber);
    const current = overrides[valueKey] ?? {
      weightKg: weightFor(row),
      reps: repsDefaultForSet(row, setNumber),
      completedAt: null,
    };
    const nextOverrides: Record<string, SetOverride> = {
      ...overrides,
      [valueKey]: {
        ...current,
        completedAt: wasDone ? null : new Date().toISOString(),
      },
    };
    setDoneKeys(nextKeys);
    setOverrides(nextOverrides);
    attempt.save({ sets: buildDraftSets(nextKeys, nextOverrides, true) });
  };

  const handleDurationChange = (next: ManualDuration) => {
    setDurationMinutes(next);
    if (manualDurationError(next) !== null) return;
    if (status === "completed") return;
    attempt.save({ optionalManualDurationMin: next });
  };

  const handleNotesChange = (next: string) => {
    setNotes(next);
    if (status === "completed") return;
    attempt.save({ notes: next });
  };

  // ── Leave (exit warning when an in-progress attempt has completed sets) ──
  const leaveNow = useCallback(async () => {
    setLeaving(true);
    try {
      if (status === "in_progress" && completedSetCount === 0) {
        // Zero completed sets: status stays «در انتظار» (draft discarded).
        await attempt.discard();
      } else if (status === "in_progress") {
        await attempt.flush();
      }
    } finally {
      setLeaving(false);
      router.replace("/workout" as never);
    }
  }, [attempt, completedSetCount, status]);

  const handleBack = () => {
    if (leaving) return;
    if (status === "in_progress" && completedSetCount > 0) {
      setExitOpen(true);
      return;
    }
    void leaveNow();
  };

  // ── Finish («اتمام تمرین») ──────────────────────────────────────────────
  const finalize = useCallback(async () => {
    if (finishing) return;
    if (manualDurationError(durationMinutes) !== null) {
      setFinishOpen(false);
      show("مدت تمرین معتبر نیست.", "error");
      return;
    }
    setFinishing(true);
    try {
      const nowIso = new Date().toISOString();
      const startedAt = attempt.startedAt || nowIso;
      const sets: CompleteWorkoutPayload["sets"] = [];
      rows.forEach((row, exerciseIndex) => {
        const total = setCountOf(row);
        for (let setNumber = 1; setNumber <= total; setNumber += 1) {
          const completed = Boolean(doneKeys[`${exerciseIndex}:${setNumber}`]);
          const override = overrides[draftSetKey(row.exercise, setNumber)];
          const weightKg = override ? override.weightKg : weightFor(row);
          const reps = override ? override.reps : repsDefaultForSet(row, setNumber);
          sets.push({
            exercise_id: row.exercise,
            set_number: setNumber,
            actual_reps: completed && !row.target_duration_seconds ? reps : null,
            actual_weight_kg: completed ? weightKg : null,
            actual_duration_seconds:
              completed && row.target_duration_seconds
                ? durationTargetForSet(
                    row.target_duration_seconds,
                    Array.isArray(row.target_duration_per_set) ? row.target_duration_per_set : null,
                    setNumber,
                  )
                : null,
            is_completed: completed,
          });
        }
      });
      const payload: CompleteWorkoutPayload = {
        client_session_uuid: attempt.sessionId,
        plan_day_id: day.id,
        started_at: startedAt,
        completed_at: nowIso,
        ...(durationMinutes !== null ? { duration_minutes: durationMinutes } : {}),
        client_notes: notes.trim(),
        sets,
      };
      setFinishOpen(false);
      if (!isOnlineNow()) {
        await enqueueWorkoutSubmission({ orgId, payload });
        attempt.clearLocal();
        setBuffered(true);
        show(OFFLINE_SAVE_MESSAGE, "error");
        return;
      }
      try {
        await completeWorkout(orgId, payload);
      } catch (error) {
        if (error instanceof ApiError && error.status === 0) {
          await enqueueWorkoutSubmission({ orgId, payload });
          attempt.clearLocal();
          setBuffered(true);
          show(OFFLINE_SAVE_MESSAGE, "error");
          return;
        }
        // The server names a rejected `duration_minutes` INVALID_FIELD; keep the
        // message in Persian instead of surfacing the API's English sentence.
        if (error instanceof ApiError && error.status === 400 && error.code === "INVALID_FIELD") {
          show(MANUAL_DURATION_RANGE_MESSAGE, "error");
          return;
        }
        show(error instanceof Error ? error.message : "ثبت جلسه انجام نشد.", "error");
        return;
      }
      attempt.clearLocal();
      void queryClient.invalidateQueries({ queryKey: qk.sessions(orgId) });
      void queryClient.invalidateQueries({ queryKey: qk.today(orgId, date) });
      void queryClient.invalidateQueries({ queryKey: qk.schedule(orgId) });
      show("جلسه ثبت شد. کارتونی عالی بود!", "success");
      router.replace("/workout" as never);
    } catch {
      show("ثبت جلسه انجام نشد.", "error");
    } finally {
      setFinishing(false);
    }
  }, [
    attempt,
    date,
    day.id,
    doneKeys,
    durationMinutes,
    finishing,
    notes,
    orgId,
    overrides,
    rows,
    show,
  ]);

  const handleFinishClick = () => {
    if (status === "completed" || completedSetCount === 0 || finishing) return;
    if (remainingSets > 0) {
      setFinishOpen(true);
      return;
    }
    void finalize();
  };

  const guideExercise =
    guideIndex !== null ? flowExercises[guideIndex] ?? null : null;
  const durationInvalid = manualDurationError(durationMinutes) !== null;
  const statusTone =
    status === "completed" ? "success" : status === "in_progress" ? "warning" : "primary";
  const statusLabel =
    status === "completed"
      ? "تکمیل‌شده"
      : status === "in_progress"
        ? "در جریان · ذخیره خودکار"
        : "در انتظار";
  const barColor =
    status === "completed"
      ? theme.colors.success
      : status === "in_progress"
        ? theme.colors.warning
        : theme.colors.primary;

  const blocks = buildSupersetBlocks(rows);

  const renderSetChip = (row: DayRow, exerciseIndex: number, setNumber: number) => {
    const done = Boolean(doneKeys[`${exerciseIndex}:${setNumber}`]);
    const override = overrides[draftSetKey(row.exercise, setNumber)];
    const actual = actualSetLabel(row, override, done);
    const skipped = status === "completed" && !done;
    return (
      <Pressable
        key={setNumber}
        accessibilityRole="button"
        accessibilityState={{ selected: done, disabled: status === "completed" }}
        accessibilityLabel={`ست ${setNumber} ${exerciseName(row)}${done ? " — انجام شد" : " — انجام نشد"}`}
        disabled={status === "completed"}
        onPress={() => toggleSet(exerciseIndex, setNumber)}
        style={({ pressed }) => ({
          flex: 1,
          minHeight: 44,
          alignItems: "center",
          justifyContent: "center",
          gap: 2,
          paddingHorizontal: 6,
          paddingVertical: 6,
          borderRadius: theme.radius.md,
          borderWidth: 1,
          borderColor: done ? theme.colors.success : theme.colors.border,
          backgroundColor: done ? theme.colors.success : theme.colors.surfaceSubtle,
          opacity: pressed && status !== "completed" ? 0.85 : 1,
        })}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {done ? (
            <Check size={12} color={theme.colors.onPrimary} strokeWidth={2.6} />
          ) : (
            <View
              style={{
                width: 9,
                height: 9,
                borderRadius: 5,
                borderWidth: 1,
                borderColor: theme.colors.borderStrong,
              }}
            />
          )}
          <AppText
            variant="overline"
            weight="extrabold"
            numeric
            style={{
              color: done
                ? theme.colors.onPrimary
                : skipped
                  ? theme.colors.textMuted
                  : theme.colors.textSecondary,
            }}
          >
            ست {toPersianDigits(setNumber)}
          </AppText>
        </View>
        {actual ? (
          <AppText
            variant="overline"
            numeric
            style={{ color: theme.colors.onPrimary, fontSize: 9, opacity: 0.9 }}
          >
            {actual}
          </AppText>
        ) : skipped ? (
          <AppText variant="overline" style={{ color: theme.colors.textMuted, fontSize: 9 }}>
            انجام نشد
          </AppText>
        ) : null}
      </Pressable>
    );
  };

  const renderExerciseCard = (exerciseIndex: number) => {
    const row = rows[exerciseIndex];
    if (!row) return null;
    const total = setCountOf(row);
    let doneSets = 0;
    let actualVolume = 0;
    for (let setNumber = 1; setNumber <= total; setNumber += 1) {
      if (!doneKeys[`${exerciseIndex}:${setNumber}`]) continue;
      doneSets += 1;
      const recorded = overrides[draftSetKey(row.exercise, setNumber)];
      if (!recorded || row.target_duration_seconds) continue;
      const weight = Number(recorded.weightKg ?? 0);
      const reps = Number(recorded.reps ?? 0);
      if (weight > 0 && reps > 0) actualVolume += weight * reps;
    }
    const isAllDone = total > 0 && doneSets === total;
    const metaParts = [`${toPersianDigits(total)} ست`, repsMetaLabel(row)];
    if (row.target_weight_kg !== null && row.target_weight_kg !== undefined) {
      metaParts.push(`${toPersianDigits(row.target_weight_kg)} کیلوگرم`);
    }
    if (row.rest_interval_seconds) {
      metaParts.push(`استراحت ${toPersianDigits(row.rest_interval_seconds)}ث`);
    }
    return (
      <Card
        key={`${row.exercise}-${exerciseIndex}`}
        style={{
          gap: 10,
          borderColor: isAllDone
            ? theme.colors.successBorder
            : doneSets > 0
              ? theme.colors.warningBorder
              : theme.colors.border,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
          <View style={{ flex: 1, gap: 3 }}>
            <AppText variant="body" weight="semibold">
              {exerciseName(row)}
            </AppText>
            <AppText variant="caption" tone="secondary">
              {metaParts.join(" · ")}
            </AppText>
          </View>
          <IconButton
            icon={HelpCircle}
            label={`راهنمای حرکت ${exerciseName(row)}`}
            onPress={() => setGuideIndex(exerciseIndex)}
          />
        </View>

        {(status === "completed" || doneSets > 0) && (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Badge
              label={`انجام‌شده: ${toPersianDigits(doneSets)} از ${toPersianDigits(total)} ست`}
              tone={isAllDone ? "success" : "warning"}
            />
            {actualVolume > 0 ? (
              <Badge
                label={`حجم: ${toPersianDigits(Math.round(actualVolume))} کیلو`}
                tone="neutral"
              />
            ) : null}
          </View>
        )}

        <View style={{ flexDirection: "row", alignItems: "stretch", gap: 6 }}>
          {Array.from({ length: total }).map((_, index) =>
            renderSetChip(row, exerciseIndex, index + 1),
          )}
        </View>
      </Card>
    );
  };

  const renderSupersetPanel = (block: SupersetBlock) => {
    const group = block.group as string;
    const indexes = block.indexes;
    const maxSets = maxSetsForRows(rows, indexes);
    return (
      <View
        key={`superset-${group}`}
        accessibilityLabel={block.label}
        style={{
          gap: 10,
          borderWidth: 1,
          borderColor: theme.colors.border,
          borderRadius: theme.radius.lg,
          backgroundColor: theme.colors.primarySubtle,
          padding: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Link2 size={14} color={theme.colors.brandInk} strokeWidth={2.3} />
            <AppText variant="caption" weight="bold" style={{ color: theme.colors.brandInk }}>
              {block.label}
            </AppText>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <Zap size={12} color={theme.colors.brandInk} strokeWidth={2.2} />
            <AppText variant="overline" weight="semibold" style={{ color: theme.colors.brandInk }}>
              اجرای پیوسته
            </AppText>
          </View>
        </View>
        {Array.from({ length: maxSets }).map((_, roundIndex) => {
          const round = roundIndex + 1;
          const active = indexes.filter((memberIndex) => setCountOf(rows[memberIndex] as DayRow) >= round);
          const lastActive = active[active.length - 1];
          const restSeconds =
            lastActive !== undefined ? rows[lastActive]?.rest_interval_seconds ?? 0 : 0;
          return (
            <View key={round} style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <AppText variant="overline" tone="secondary" weight="semibold">
                  دور {toPersianDigits(round)} از {toPersianDigits(maxSets)}
                </AppText>
                {restSeconds > 0 ? (
                  <AppText variant="overline" tone="muted">
                    {toPersianDigits(restSeconds)} ثانیه
                  </AppText>
                ) : null}
              </View>
              <View style={{ flexDirection: "row", alignItems: "stretch", gap: 6 }}>
                {active.map((memberIndex, memberPosition) => {
                  const row = rows[memberIndex] as DayRow;
                  const badge = supersetBadgeFor(rows, memberIndex);
                  return (
                    <View
                      key={`${memberIndex}-${round}`}
                      style={{ flex: 1, flexDirection: "row", alignItems: "stretch", gap: 4 }}
                    >
                      {memberPosition > 0 ? (
                        <View style={{ justifyContent: "center" }}>
                          <ArrowLeft size={14} color={theme.colors.brandInk} strokeWidth={2.2} />
                        </View>
                      ) : null}
                      <View
                        style={{
                          flex: 1,
                          gap: 6,
                          borderWidth: 1,
                          borderColor: theme.colors.border,
                          borderRadius: theme.radius.md,
                          backgroundColor: theme.colors.surface,
                          padding: 8,
                        }}
                      >
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                          <View
                            style={{
                              width: 20,
                              height: 20,
                              borderRadius: 10,
                              alignItems: "center",
                              justifyContent: "center",
                              backgroundColor: theme.colors.primary,
                            }}
                          >
                            <AppText variant="overline" weight="extrabold" style={{ color: theme.colors.onPrimary }}>
                              {badge?.letter ?? "A"}
                            </AppText>
                          </View>
                          <AppText
                            variant="caption"
                            weight="bold"
                            numberOfLines={1}
                            style={{ flex: 1 }}
                          >
                            {exerciseName(row)}
                          </AppText>
                          <IconButton
                            icon={HelpCircle}
                            label={`راهنمای حرکت ${exerciseName(row)}`}
                            onPress={() => setGuideIndex(memberIndex)}
                          />
                        </View>
                        <AppText variant="overline" tone="muted" numberOfLines={1}>
                          {repsMetaLabel(row)}
                        </AppText>
                        {renderSetChip(row, memberIndex, round)}
                      </View>
                    </View>
                  );
                })}
              </View>
            </View>
          );
        })}
      </View>
    );
  };

  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      contentContainerStyle={{ gap: theme.spacing.lg, paddingBottom: theme.spacing["4xl"] }}
    >
      {/* Contextual top bar */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="بازگشت به تمرین‌های من"
          onPress={handleBack}
          hitSlop={8}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6 }}
        >
          <ArrowRight size={16} color={theme.colors.text} strokeWidth={2.3} />
          <AppText variant="caption" weight="extrabold">
            تمرین‌های من
          </AppText>
        </Pressable>
        <Badge label={statusLabel} tone={statusTone} />
      </View>

      {/* Completed success banner */}
      {status === "completed" ? (
        <Card
          style={{
            backgroundColor: theme.colors.successSubtle,
            borderColor: theme.colors.successBorder,
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 10,
          }}
        >
          <CheckCircle2 size={22} color={theme.colors.success} strokeWidth={2.4} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText variant="caption" weight="extrabold" style={{ color: theme.colors.success }}>
              تمرین با موفقیت ثبت و تکمیل شد!
            </AppText>
            <AppText variant="caption" tone="secondary">
              این جلسه در تاریخچه تمرینات شما ذخیره شد و در آمار پایبندی محاسبه می‌شود.
            </AppText>
          </View>
        </Card>
      ) : null}

      {/* Title & progress card */}
      <Card style={{ gap: 10 }}>
        <View style={{ gap: 2 }}>
          <AppText variant="caption" tone="muted">
            {date ? formatJalaliDate(date, { format: "full" }) : ""}
          </AppText>
          <AppText variant="title" weight="extrabold">
            {day.name}
          </AppText>
          <AppText variant="caption" tone="secondary">
            {detail.plan.name}
          </AppText>
        </View>

        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <MetaChip label={`${toPersianDigits(rows.length)} حرکت`} />
          <MetaChip label={`${toPersianDigits(totalSets)} ست`} />
          {status === "in_progress" ? (
            <Badge label="ذخیره موقت خودکار" tone="warning" />
          ) : null}
          {queued ? <Badge label="در صف ارسال" tone="warning" /> : null}
        </View>

        <OfflineStatusLine
          pack={query.pack}
          stale={query.packStale}
          usingPack={query.isOfflineFallback}
        />

        <View style={{ gap: 5 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <AppText variant="caption" weight="bold" tone="secondary">
              پیشرفت جلسه
            </AppText>
            <AppText
              variant="caption"
              weight="extrabold"
              numeric
              style={{ color: barColor }}
            >
              {toPersianDigits(completedSetCount)} از {toPersianDigits(totalSets)} ست
            </AppText>
          </View>
          <View
            accessibilityRole="progressbar"
            accessibilityValue={{ min: 0, max: 100, now: progressPct }}
            style={{
              height: 10,
              borderRadius: 5,
              backgroundColor: theme.colors.surfaceSubtle,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                height: "100%",
                width: `${Math.min(100, Math.max(0, progressPct))}%`,
                borderRadius: 5,
                backgroundColor: barColor,
              }}
            />
          </View>
        </View>
      </Card>

      {/* Exercise checklist with per-set chips */}
      {rows.length === 0 ? (
        <Card style={{ alignItems: "center", gap: 4 }}>
          <AppText variant="body" weight="bold">
            این جلسه حرکتی ندارد
          </AppText>
          <AppText variant="caption" tone="muted">
            مربی هنوز حرکتی برای این روز ثبت نکرده است.
          </AppText>
        </Card>
      ) : (
        <View style={{ gap: 10 }}>
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 2,
            }}
          >
            <AppText variant="caption" weight="bold" tone="secondary">
              {status === "completed"
                ? "آنچه در این جلسه انجام شد"
                : "هر حرکتی را که انجام دادی علامت بزن"}
            </AppText>
            <AppText variant="overline" tone="muted" numeric>
              {toPersianDigits(completedExercises)} از {toPersianDigits(rows.length)} حرکت
            </AppText>
          </View>

          {blocks.map((block) =>
            block.kind === "solo" ? (
              <View key={`solo-${block.indexes[0]}`}>
                {renderExerciseCard(block.indexes[0] as number)}
              </View>
            ) : (
              renderSupersetPanel(block)
            ),
          )}
        </View>
      )}

      {rows.length > 0 ? (
        <>
          {/* Optional manual duration (auto-saved on the draft) */}
          <Card style={{ gap: 8 }}>
            <DurationField
              value={durationMinutes}
              onChange={handleDurationChange}
              testID="overview-duration-minutes"
            />
          </Card>

          {/* Optional session note */}
          <Card style={{ gap: 8 }}>
            <AppText variant="caption" weight="bold">
              یادداشت این جلسه
            </AppText>
            <View
              style={{
                borderRadius: theme.radius.md,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surfaceSubtle,
              }}
            >
              <NotesField
                value={notes}
                onChangeText={handleNotesChange}
                editable={status !== "completed"}
              />
            </View>
          </Card>

          {/* CTA matrix */}
          {buffered ? (
            <Card
              style={{
                backgroundColor: theme.colors.warningSubtle,
                borderColor: theme.colors.warningBorder,
                gap: 6,
              }}
            >
              <AppText variant="caption" weight="bold" style={{ color: theme.colors.warning }}>
                {OFFLINE_SAVE_MESSAGE.split("\n")[0]}
              </AppText>
              <Button
                label="بازگشت به تمرین‌ها"
                variant="secondary"
                onPress={() => router.replace("/workout" as never)}
              />
            </Card>
          ) : status === "completed" ? (
            <View
              style={{
                minHeight: 52,
                borderRadius: theme.radius.lg,
                backgroundColor: theme.colors.success,
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "row",
                gap: 8,
              }}
            >
              <Check size={18} color={theme.colors.onPrimary} strokeWidth={2.6} />
              <AppText variant="body" weight="extrabold" style={{ color: theme.colors.onPrimary }}>
                تمرین تکمیل‌شده است
              </AppText>
            </View>
          ) : completedSetCount === 0 ? (
            <View style={{ gap: 8 }}>
              <Button
                label={queued ? "در صف ارسال" : "شروع تمرین"}
                size="lg"
                icon={Play}
                disabled={queued || durationInvalid}
                onPress={() =>
                  router.push(`/session/${day.id}?date=${encodeURIComponent(date)}` as never)
                }
              />
              <Button label="اتمام تمرین" variant="secondary" disabled onPress={() => undefined} />
            </View>
          ) : allDone ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="اتمام تمرین"
              disabled={finishing}
              onPress={() => void finalize()}
              style={{
                minHeight: 52,
                borderRadius: theme.radius.lg,
                backgroundColor: theme.colors.success,
                alignItems: "center",
                justifyContent: "center",
                flexDirection: "row",
                gap: 8,
                opacity: finishing ? 0.6 : 1,
              }}
            >
              <Check size={18} color={theme.colors.onPrimary} strokeWidth={2.6} />
              <AppText variant="body" weight="extrabold" style={{ color: theme.colors.onPrimary }}>
                {finishing ? "در حال ثبت…" : "اتمام تمرین"}
              </AppText>
            </Pressable>
          ) : (
            <View style={{ gap: 8 }}>
              <Button
                label="ادامه تمرین"
                size="lg"
                icon={Play}
                onPress={() =>
                  router.push(`/session/${day.id}?date=${encodeURIComponent(date)}` as never)
                }
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="اتمام تمرین"
                disabled={finishing}
                onPress={handleFinishClick}
                style={{
                  minHeight: 46,
                  borderRadius: theme.radius.lg,
                  backgroundColor: theme.colors.success,
                  alignItems: "center",
                  justifyContent: "center",
                  flexDirection: "row",
                  gap: 6,
                  opacity: finishing ? 0.6 : 1,
                }}
              >
                <Check size={16} color={theme.colors.onPrimary} strokeWidth={2.6} />
                <AppText variant="caption" weight="extrabold" style={{ color: theme.colors.onPrimary }}>
                  اتمام تمرین
                </AppText>
              </Pressable>
            </View>
          )}
        </>
      ) : null}

      <ExerciseGuideSheet
        visible={guideIndex !== null}
        onClose={() => setGuideIndex(null)}
        exercise={guideExercise}
        usingPack={query.isOfflineFallback}
        online={online}
      />

      <Dialog
        visible={exitOpen}
        title="تمرین هنوز تمام نشده است"
        message={`پیشرفت شما (${toPersianDigits(completedSetCount)} از ${toPersianDigits(totalSets)} ست) به‌صورت خودکار به‌عنوان «در جریان» ذخیره می‌شود تا بعداً ادامه دهید.`}
        confirmLabel="خروج و ذخیره موقت"
        cancelLabel="ادامه تمرین"
        busy={leaving}
        onCancel={() => setExitOpen(false)}
        onConfirm={() => {
          setExitOpen(false);
          void leaveNow();
        }}
      />

      <Dialog
        visible={finishOpen}
        title="اتمام تمرین با ست‌های ناقص؟"
        message={`${toPersianDigits(remainingSets)} ست هنوز علامت نخورده است. آیا مطمئنید می‌خواهید تمرین را تمام کنید؟`}
        confirmLabel="بله، اتمام تمرین"
        cancelLabel="انصراف"
        busy={finishing}
        onCancel={() => setFinishOpen(false)}
        onConfirm={() => void finalize()}
      />
    </AppScreen>
  );
}

/** Compact multiline note field without the visual weight of a labelled Input. */
function NotesField({
  value,
  onChangeText,
  editable,
}: {
  value: string;
  onChangeText: (value: string) => void;
  editable: boolean;
}) {
  const theme = useTheme();
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      editable={editable}
      multiline
      numberOfLines={3}
      placeholder="مثلاً: وزنه پرس سینه را زیاد کردم، انرژی خوب بود…"
      placeholderTextColor={theme.colors.textMuted}
      style={{
        minHeight: 72,
        padding: 12,
        color: theme.colors.text,
        textAlignVertical: "top",
        textAlign: "right",
        fontSize: 13,
        lineHeight: 20,
      }}
    />
  );
}
