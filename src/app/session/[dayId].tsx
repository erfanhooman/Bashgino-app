import { router, useLocalSearchParams } from "expo-router";
import { useMutation } from "@tanstack/react-query";
import * as Haptics from "expo-haptics";
import {
  Check,
  ChevronRight,
  Clock,
  Dumbbell,
  Info,
  Link2,
  ListOrdered,
  Minus,
  Plus,
  SkipForward,
  Timer,
  X,
} from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { BackHandler, Pressable, ScrollView, TextInput, View } from "react-native";
import { Image } from "expo-image";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { OfflineStatusLine } from "@/components/offline/OfflineStatus";
import { Button, IconButton } from "@/components/ui/button";
import { ErrorState, LoadingBlock } from "@/components/ui/layout";
import { Dialog, Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, MetaChip } from "@/components/ui/surface";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { RestRing } from "@/components/workout/RestRing";
import { ExerciseGuideSheet } from "@/features/workout/ExerciseGuideSheet";
import { MANUAL_DURATION_RANGE_MESSAGE } from "@/features/workout/manualDuration";
import { useWorkoutAttempt } from "@/features/workout/useWorkoutAttempt";
import type { DraftSet } from "@/features/workout/workoutDraft";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useOfflineWorkoutDay } from "@/hooks/useOfflineWorkout";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useSessionMachine, type SessionSeed } from "@/hooks/useSessionMachine";
import { ApiError } from "@/services/api/client";
import { completeWorkout } from "@/services/api/endpoints";
import { OFFLINE_QUEUED_LABEL, OFFLINE_SAVE_MESSAGE } from "@/services/offline/copy";
import { isOnlineNow } from "@/services/offline/network";
import { enqueueWorkoutSubmission } from "@/services/offline/outbox";
import type { OfflinePackDocument } from "@/services/offline/pack";
import { qk, queryClient } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import {
  activeSupersetGroups,
  createSession,
  durationTargetForSet,
  formatRest,
  stepKey,
  supersetLetter,
  supersetPositionOf,
  toPersianDigits,
  type FlowExercise,
} from "@bashgino/domain";
import type {
  CompleteWorkoutPayload,
  TrainingPlanDay as ApiPlanDay,
  WorkoutDaySession,
} from "@bashgino/types";

// Persian digits throughout: the header clock sits next to «حرکت ۱ از ۱۲», and a
// Latin 00:08 between Persian numerals reads as a different, foreign value.
const formatClock = (seconds: number) => {
  const minutes = String(Math.floor(seconds / 60)).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  return toPersianDigits(`${minutes}:${remainder}`);
};

/**
 * Rep prescription for a runner chip (card #43): timed work is expressed in
 * seconds, a pyramid as its per-set list, and a uniform row as the stored
 * range. The list is LTR-isolated so «۱۲ · ۱۰ · ۸» never reorders inside RTL
 * copy (same fix as the shared `ltrIsolate` phone/email helper).
 */
function repsTargetLabel(exercise: {
  durationSeconds: number | null;
  durationPerSet?: number[] | null;
  repsPerSet?: number[] | null;
  reps: string;
}): string {
  if (exercise.durationSeconds) {
    const perSet = (exercise.durationPerSet ?? []).filter(
      (target) => Number.isInteger(target) && target >= 1 && target <= 3600,
    );
    if (perSet.length > 0) {
      return `${ltrIsolate(perSet.map((target) => toPersianDigits(target)).join(" · "))} ثانیه`;
    }
    return `${toPersianDigits(exercise.durationSeconds)} ثانیه`;
  }
  const perSet = (exercise.repsPerSet ?? []).filter(
    (target) => Number.isInteger(target) && target >= 1 && target <= 999,
  );
  if (perSet.length > 0) {
    return `${ltrIsolate(perSet.map((target) => toPersianDigits(target)).join(" · "))} تکرار`;
  }
  return `${toPersianDigits(exercise.reps)} تکرار`;
}

/**
 * Guided workout (card #161) — a view over the live workout draft.
 *
 * It seeds the session machine from the saved draft (completed sets, per-set
 * weight/reps, startedAt), auto-saves every real progress change through the
 * debounced draft writer, and never finalizes silently: «اتمام تمرین» on the
 * finish state calls the completion endpoint. Closing (X / Android back)
 * returns to the day overview with `?date=` — never to /workout and never with
 * the exit warning; that warning lives on the overview's back-to-«تمرین‌های من»
 * only (card #163). With zero completed sets the tweak-only draft is discarded
 * and the attempt stays «در انتظار».
 */
export default function SessionScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const params = useLocalSearchParams<{ dayId: string; date?: string }>();
  const query = useOfflineWorkoutDay(orgId, params.dayId, params.date);

  const ids = useMemo(
    () => (query.data?.day.exercises ?? []).map((exercise) => exercise.exercise),
    [query.data],
  );
  const catalogue = useExerciseCatalogueSlice(ids);

  const names = useMemo(
    () => ({ ...(query.pack?.catalogue.names ?? {}), ...(catalogue.data?.names ?? {}) }),
    [query.pack, catalogue.data],
  );
  const images = useMemo(
    () => ({ ...(query.pack?.catalogue.images ?? {}), ...(catalogue.data?.images ?? {}) }),
    [query.pack, catalogue.data],
  );

  const exercises = useMemo<FlowExercise[]>(
    () =>
      (query.data?.day.exercises ?? [])
        .slice()
        .sort((a, b) => a.order_index - b.order_index)
        .map((exercise) => ({
          exerciseId: exercise.exercise,
          name: names[exercise.exercise] ?? exercise.exercise_name,
          canonicalName: exercise.exercise_name,
          frames: images[exercise.exercise] ? [images[exercise.exercise] as string] : [],
          targetSets: exercise.target_sets,
          reps: exercise.target_reps,
          // Pyramid/variable scheme (card #43): the machine seeds each set's
          // editable target from this list; null = uniform lower bound.
          repsPerSet: Array.isArray(exercise.target_reps_per_set)
            ? [...exercise.target_reps_per_set]
            : null,
          // Opaque superset id; the runner only compares it with its siblings.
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
    [query.data, names, images],
  );

  const waitingForPack = !query.data && !query.isError && !query.packLoaded;

  if (query.isLoading || waitingForPack) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.bg, justifyContent: "center" }}>
        <LoadingBlock label="در حال آماده‌سازی جلسه…" />
      </View>
    );
  }

  if (!query.data?.day) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.bg, padding: theme.spacing.lg, justifyContent: "center", gap: 12 }}>
        <OfflineStatusLine pack={query.pack} stale={query.packStale} usingPack />
        <ErrorState message="جلسه بارگذاری نشد." onRetry={() => void query.refetch()} />
        <Button label="بازگشت" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  return (
    <SessionAttemptGate
      orgId={orgId as string}
      day={query.data.day}
      planName={query.data.plan?.name ?? ""}
      date={query.data.date ?? params.date ?? ""}
      serverSession={query.data.session}
      exercises={exercises}
      pack={query.pack}
      packStale={query.packStale}
      usingPack={query.isOfflineFallback}
    />
  );
}

/**
 * Resolves the live draft (server copy + AsyncStorage backup) before mounting
 * the machine, so its first render already sees real draft progress — and when
 * the draft is gone (completed or discarded) the machine opens on step 1.
 */
function SessionAttemptGate({
  orgId,
  day,
  planName,
  date,
  serverSession,
  exercises,
  pack,
  packStale,
  usingPack,
}: {
  orgId: string;
  day: ApiPlanDay;
  planName: string;
  date: string;
  serverSession: WorkoutDaySession | null;
  exercises: FlowExercise[];
  pack: OfflinePackDocument | null;
  packStale: boolean;
  usingPack: boolean;
}) {
  const theme = useTheme();
  const attempt = useWorkoutAttempt({
    orgId,
    dayId: day.id,
    date,
    planDayId: day.id,
    serverSession,
    ready: true,
    exercises,
  });

  if (attempt.hydrating) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.bg, justifyContent: "center" }}>
        <LoadingBlock label="در حال آماده‌سازی جلسه…" />
      </View>
    );
  }

  return (
    <SessionRunner
      orgId={orgId}
      day={day}
      planName={planName}
      date={date}
      exercises={exercises}
      initialDraft={attempt.draft}
      attempt={attempt}
      pack={pack}
      packStale={packStale}
      usingPack={usingPack}
    />
  );
}

function SessionRunner({
  orgId,
  day,
  planName,
  date,
  exercises,
  initialDraft,
  attempt,
  pack,
  packStale,
  usingPack,
}: {
  orgId: string;
  day: ApiPlanDay;
  planName: string;
  date: string;
  exercises: FlowExercise[];
  initialDraft: ReturnType<typeof useWorkoutAttempt>["draft"];
  attempt: ReturnType<typeof useWorkoutAttempt>;
  pack: OfflinePackDocument | null;
  packStale: boolean;
  usingPack: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { show } = useSnackbar();
  const online = useOnlineStatus();

  // Seed the machine from the saved draft: the confirmed union, per-set weight
  // and reps, and the draft's startedAt (elapsed time derives from it). With no
  // explicit target the hook resumes at the first incomplete set — or the
  // finish phase when every set is already complete.
  const seed = useMemo<SessionSeed>(() => {
    const initialCompleted: Record<string, true> = {};
    const initialWeights: Record<string, number> = {};
    const initialReps: Record<string, number> = {};
    if (initialDraft) {
      for (const set of initialDraft.sets) {
        const exerciseIndex = exercises.findIndex(
          (exercise) => exercise.exerciseId === set.exerciseId,
        );
        if (exerciseIndex < 0) continue;
        const exercise = exercises[exerciseIndex];
        if (!exercise) continue;
        if (set.setIndex < 1 || set.setIndex > Math.max(1, Math.min(exercise.targetSets || 1, 50))) {
          continue;
        }
        const key = `${exerciseIndex}:${set.setIndex}`;
        if (set.completed) initialCompleted[key] = true;
        if (typeof set.weightKg === "number") initialWeights[key] = set.weightKg;
        if (typeof set.reps === "number") initialReps[key] = set.reps;
      }
    }
    return {
      initialCompleted,
      initialWeights,
      initialReps,
      startedAt: initialDraft?.startedAt ?? null,
    };
    // The machine hook reads its seed once on mount; recomputing must not reseed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const machine = useSessionMachine(exercises, seed);
  const [listOpen, setListOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);
  const [offlineQueued, setOfflineQueued] = useState(false);

  // Start the attempt (clock derives from startedAt; nothing is saved yet).
  useEffect(() => {
    attempt.begin(initialDraft?.startedAt || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Superset badges (card #42): same first-appearance order and A/B/C letters
  // as the builder, and the same singleton rule — a group with one row is solo.
  const supersetGroups = useMemo(() => activeSupersetGroups(exercises), [exercises]);
  const supersetBadgeAt = (exerciseIndex: number | null | undefined) => {
    if (exerciseIndex === null || exerciseIndex === undefined) return null;
    const group = exercises[exerciseIndex]?.supersetGroup;
    if (!group || !supersetGroups.includes(group)) return null;
    return {
      label: `سوپرست ${toPersianDigits(supersetGroups.indexOf(group) + 1)}`,
      letter: supersetLetter(supersetPositionOf(exercises, exerciseIndex)),
    };
  };
  const currentSuperset = supersetBadgeAt(machine.currentStep?.exerciseIndex);
  const nextSuperset = supersetBadgeAt(machine.nextStep?.exerciseIndex);
  const currentGroup = machine.currentStep
    ? exercises[machine.currentStep.exerciseIndex]?.supersetGroup ?? null
    : null;
  const currentRounds = currentGroup
    ? exercises
        .filter((item) => item.supersetGroup === currentGroup)
        .reduce((max, item) => Math.max(max, Math.max(1, item.targetSets || 1)), 1)
    : 1;

  const { state, currentExercise } = machine;
  const phase = state.phase;

  // Completion stamps for the draft's completed sets (client-side only; the
  // API stores is_completed, the timestamp lives in the local backup).
  const initialStamps = useMemo<Record<string, string>>(() => {
    const stamps: Record<string, string> = {};
    if (initialDraft) {
      for (const set of initialDraft.sets) {
        if (!set.completed || !set.completedAt) continue;
        const exerciseIndex = exercises.findIndex(
          (item) => item.exerciseId === set.exerciseId,
        );
        if (exerciseIndex < 0) continue;
        stamps[`${exerciseIndex}:${set.setIndex}`] = set.completedAt;
      }
    }
    return stamps;
    // Initial mount only: the draft arrives once, via the gate.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const completedAtRef = useRef<Record<string, string>>(initialStamps);

  // Haptic cues on rest countdown finish and tick warnings
  useEffect(() => {
    if (phase === "rest") {
      if (state.restRemaining === 0) {
        void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } else if (state.restRemaining <= 3 && state.restRemaining > 0) {
        void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      }
    }
  }, [phase, state.restRemaining]);

  const handleConfirm = () => {
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    machine.confirm();
  };

  // ── Auto-save: only real progress (completed sets, edited weight/reps) ────
  const defaults = useMemo(() => createSession(exercises), [exercises]);
  const progressSig = useMemo(
    () => JSON.stringify({ c: state.completed, r: state.reps, w: state.weights }),
    [state.completed, state.reps, state.weights],
  );
  const lastSavedSigRef = useRef<string | null>(null);
  const saveDraft = attempt.save;
  useEffect(() => {
    if (lastSavedSigRef.current === null) {
      // First render after seeding is the baseline — never a "change".
      lastSavedSigRef.current = progressSig;
      return;
    }
    if (lastSavedSigRef.current === progressSig) return;
    lastSavedSigRef.current = progressSig;
    const nowIso = new Date().toISOString();
    const touched: DraftSet[] = [];
    for (const step of state.steps) {
      const key = stepKey(step);
      const exercise = exercises[step.exerciseIndex];
      if (!exercise) continue;
      const completed = Boolean(state.completed[key]);
      const reps = state.reps[key];
      const weight = state.weights[key];
      const modified =
        (reps !== undefined && reps !== defaults.reps[key]) ||
        (weight !== undefined && weight !== defaults.weights[key]);
      if (!completed && !modified) continue;
      if (completed && !completedAtRef.current[key]) completedAtRef.current[key] = nowIso;
      touched.push({
        exerciseId: exercise.exerciseId,
        setIndex: step.setNumber,
        weightKg: weight ?? null,
        reps: reps ?? null,
        completed,
        completedAt: completed ? (completedAtRef.current[key] ?? null) : null,
      });
    }
    saveDraft({ sets: touched });
  }, [
    progressSig,
    saveDraft,
    state.completed,
    state.reps,
    state.weights,
    state.steps,
    exercises,
    defaults,
  ]);

  const buildPayload = (): CompleteWorkoutPayload => {
    const nowIso = new Date().toISOString();
    const sets = state.steps.map((step) => {
      const exercise = exercises[step.exerciseIndex];
      const key = stepKey(step);
      const completed = Boolean(state.completed[key]);
      const weight = state.weights[key];
      return {
        exercise_id: exercise?.exerciseId ?? "",
        set_number: step.setNumber,
        actual_reps: completed && !exercise?.durationSeconds ? state.reps[key] ?? null : null,
        actual_weight_kg: completed
          ? weight !== undefined && weight !== null
            ? weight
            : exercise?.weightKg ?? null
          : null,
        actual_duration_seconds:
          completed && exercise?.durationSeconds
            ? durationTargetForSet(exercise.durationSeconds, exercise.durationPerSet, step.setNumber)
            : null,
        is_completed: completed,
      };
    });
    const durationMinutes = attempt.draft?.optionalManualDurationMin ?? null;
    return {
      client_session_uuid: attempt.sessionId,
      plan_day_id: day.id,
      started_at: attempt.startedAt || state.startedAt,
      completed_at: nowIso,
      ...(durationMinutes !== null ? { duration_minutes: durationMinutes } : {}),
      client_notes: attempt.draft?.notes || "",
      sets,
    };
  };

  /**
   * Option B: buffer the exact payload and say so. The card's bilingual sentence
   * is shown as an error toast — a success toast here would be a lie.
   */
  const bufferOffline = (payload: CompleteWorkoutPayload) => {
    void enqueueWorkoutSubmission({ orgId, payload })
      .then(() => {
        attempt.clearLocal();
        setOfflineQueued(true);
        show(OFFLINE_SAVE_MESSAGE, "error");
      })
      .catch(() => {
        show("ذخیره آفلاین انجام نشد. دوباره تلاش کنید.", "error");
      });
  };

  const complete = useMutation({
    mutationFn: (payload: CompleteWorkoutPayload) => completeWorkout(orgId, payload),
    onSuccess: () => {
      attempt.clearLocal();
      void queryClient.invalidateQueries({ queryKey: qk.sessions(orgId) });
      void queryClient.invalidateQueries({ queryKey: qk.today(orgId, date) });
      void queryClient.invalidateQueries({ queryKey: qk.schedule(orgId) });
      show("جلسه ثبت شد. کارتونی عالی بود!", "success");
      router.replace("/workout" as never);
    },
    onError: (error, payload) => {
      // A request that never reached the server is the offline case even when
      // NetInfo still sees a Wi-Fi bar (dead network, DNS, captive portal).
      if (error instanceof ApiError && error.status === 0) {
        bufferOffline(payload);
        return;
      }
      // The server names a rejected `duration_minutes` INVALID_FIELD; keep the
      // message in Persian instead of surfacing the API's English sentence.
      if (error instanceof ApiError && error.status === 400 && error.code === "INVALID_FIELD") {
        show(MANUAL_DURATION_RANGE_MESSAGE, "error");
        return;
      }
      show(error instanceof Error ? error.message : "ثبت جلسه انجام نشد.", "error");
    },
  });

  const finalize = () => {
    if (complete.isPending || machine.completedCount === 0) return;
    const payload = buildPayload();
    if (!isOnlineNow()) {
      bufferOffline(payload);
      return;
    }
    complete.mutate(payload);
  };

  // ── Exit rules ────────────────────────────────────────────────────────────
  const exitToOverview = () => {
    void attempt.flush().then(() => {
      router.replace(`/workout/${day.id}?date=${encodeURIComponent(date)}` as never);
    });
  };

  const exitImmediately = () => {
    void (async () => {
      // Zero completed sets: no warning; a tweak-only draft is discarded so the
      // attempt returns to «در انتظار».
      if (attempt.status === "in_progress") {
        await attempt.discard();
      }
      router.replace(`/workout/${day.id}?date=${encodeURIComponent(date)}` as never);
    })();
  };

  // X (and Android hardware back) always lands on the day overview — never on
  // /workout, and never with the «تمرین هنوز تمام نشده است» warning. That
  // warning belongs to the overview's own back-to-«تمرین‌های من» only.
  const requestExit = () => {
    if (offlineQueued) {
      // The buffered session is already safe; just go back to the overview.
      router.replace(`/workout/${day.id}?date=${encodeURIComponent(date)}` as never);
      return;
    }
    if (attempt.status === "completed" || machine.completedCount > 0) {
      exitToOverview();
      return;
    }
    exitImmediately();
  };

  // Android's back gesture is an exit too: route it through the same checkpoint.
  const requestExitRef = useRef(requestExit);
  useEffect(() => {
    requestExitRef.current = requestExit;
  });
  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      requestExitRef.current();
      return true;
    });
    return () => subscription.remove();
  }, []);

  const progressPct = state.steps.length
    ? (machine.completedCount / state.steps.length) * 100
    : 0;

  return (
    <View
      style={{
        flex: 1,
        backgroundColor: theme.colors.bg,
        paddingTop: insets.top,
        paddingBottom: insets.bottom,
      }}
    >
      {/* App bar: exit, position, session clock, jump list */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          paddingHorizontal: theme.spacing.sm,
          paddingVertical: 6,
        }}
      >
        <IconButton icon={X} label="بستن و خروج از تمرین" onPress={requestExit} />
        <View style={{ flex: 1, alignItems: "center" }}>
          <AppText variant="caption" weight="semibold">
            {phase === "rest"
              ? "استراحت"
              : phase === "finish"
                ? "پایان جلسه"
                : currentSuperset && machine.currentStep
                  ? `${currentSuperset.label} · ${currentSuperset.letter} · ${toPersianDigits(machine.currentStep.setNumber)}/${toPersianDigits(currentRounds)}`
                  : `حرکت ${toPersianDigits(Math.min(state.stepIndex + 1, state.steps.length))} از ${toPersianDigits(
                      state.steps.length,
                    )}`}
          </AppText>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            <Clock size={11} color={theme.colors.textMuted} strokeWidth={2} />
            <AppText variant="overline" tone="muted" numeric>
              {formatClock(machine.elapsedSeconds)}
            </AppText>
          </View>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          {currentExercise ? (
            <IconButton icon={Info} label="راهنمای حرکت" onPress={() => setGuideOpen(true)} />
          ) : null}
          <IconButton icon={ListOrdered} label="فهرست حرکات" onPress={() => setListOpen(true)} />
        </View>
      </View>

      {/* Segmented exercise progress: green = complete, crimson = current */}
      <View style={{ paddingHorizontal: theme.spacing.lg, flexDirection: "row", gap: 6 }}>
        {exercises.map((exercise, exIndex) => {
          const stepsOfExercise = state.steps.filter((step) => step.exerciseIndex === exIndex);
          const allDone =
            stepsOfExercise.length > 0 &&
            stepsOfExercise.every((step) => state.completed[stepKey(step)]);
          const active =
            phase !== "finish" && state.steps[state.stepIndex]?.exerciseIndex === exIndex;
          return (
            <View
              key={`${exercise.exerciseId}-${exIndex}`}
              accessibilityRole="progressbar"
              accessibilityValue={{ min: 0, max: 100, now: Math.round(progressPct) }}
              style={{
                flex: 1,
                height: 6,
                borderRadius: 3,
                backgroundColor: allDone
                  ? theme.colors.success
                  : active
                    ? theme.colors.primary
                    : theme.colors.surfaceSubtle,
              }}
            />
          );
        })}
      </View>

      <View style={{ paddingHorizontal: theme.spacing.lg, paddingTop: theme.spacing.sm }}>
        <OfflineStatusLine pack={pack} stale={packStale} usingPack={usingPack} />
      </View>

      {phase === "finish" ? (
        <ScrollView
          contentContainerStyle={{
            padding: theme.spacing.lg,
            paddingBottom: theme.spacing["3xl"],
            gap: theme.spacing.lg,
          }}
        >
          <Card style={{ gap: 10, alignItems: "center", paddingVertical: theme.spacing["2xl"] }}>
            <View
              style={{
                width: 56,
                height: 56,
                borderRadius: 28,
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: theme.colors.successSubtle,
              }}
            >
              <Check size={28} color={theme.colors.success} strokeWidth={2.5} />
            </View>
            <AppText variant="title">تمام ست‌های جلسه ثبت شد</AppText>
            <AppText variant="caption" tone="secondary" center>
              {toPersianDigits(machine.completedCount)} از {toPersianDigits(state.steps.length)} ست ثبت شد ·
              زمان {formatClock(machine.elapsedSeconds)}
            </AppText>
          </Card>

          {offlineQueued ? (
            <Card style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Badge label={OFFLINE_QUEUED_LABEL} tone="warning" />
                <AppText variant="caption" tone="secondary">
                  با اتصال مجدد خودکار ارسال می‌شود.
                </AppText>
              </View>
              <AppText variant="caption" tone="secondary">
                {OFFLINE_SAVE_MESSAGE.split("\n")[0]}
              </AppText>
              <AppText
                variant="caption"
                tone="muted"
                style={{ writingDirection: "ltr", textAlign: "left" }}
              >
                {OFFLINE_SAVE_MESSAGE.split("\n")[1]}
              </AppText>
              <Button
                label="بازگشت"
                variant="secondary"
                onPress={() => router.replace("/workout" as never)}
              />
            </Card>
          ) : (
            <>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="اتمام تمرین"
                disabled={complete.isPending}
                onPress={finalize}
                style={{
                  minHeight: 52,
                  borderRadius: theme.radius.lg,
                  backgroundColor: theme.colors.success,
                  alignItems: "center",
                  justifyContent: "center",
                  flexDirection: "row",
                  gap: 8,
                  opacity: complete.isPending ? 0.6 : 1,
                }}
              >
                <Check size={18} color={theme.colors.onPrimary} strokeWidth={2.6} />
                <AppText variant="body" weight="extrabold" style={{ color: theme.colors.onPrimary }}>
                  {complete.isPending ? "در حال ثبت…" : "اتمام تمرین"}
                </AppText>
              </Pressable>
              <AppText variant="caption" tone="muted" center>
                تا وقتی «اتمام تمرین» را نزنید، این جلسه فقط به‌صورت «در جریان» ذخیره می‌شود.
              </AppText>
            </>
          )}
          <Button label="بازگشت به نمای تمرین" variant="secondary" onPress={exitToOverview} />
        </ScrollView>
      ) : phase === "rest" ? (
        <View style={{ flex: 1, padding: theme.spacing.lg, gap: theme.spacing.lg, alignItems: "center", justifyContent: "center" }}>
          <RestRing remaining={state.restRemaining} total={state.restTotal} />
          {machine.nextExercise ? (
            <Card style={{ width: "100%", gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                <AppText variant="overline" tone="muted">
                  حرکت بعدی
                </AppText>
                {nextSuperset ? (
                  <Badge
                    label={`${nextSuperset.label} · ${nextSuperset.letter}`}
                    tone="primary"
                    icon={<Link2 size={10} color={theme.colors.brandInk} strokeWidth={2.2} />}
                  />
                ) : null}
              </View>
              <AppText variant="subtitle" numberOfLines={2}>
                {machine.nextExercise.name}
              </AppText>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                <MetaChip label={`${toPersianDigits(machine.nextExercise.targetSets)} ست`} />
                <MetaChip label={repsTargetLabel(machine.nextExercise)} />
              </View>
            </Card>
          ) : null}
          <View style={{ flexDirection: "row", gap: 8, width: "100%" }}>
            <Button
              label="۲۰+ ثانیه"
              variant="secondary"
              onPress={() => machine.addRest(20)}
              style={{ flex: 1 }}
              icon={Plus}
            />
            <Button
              label="رد کردن استراحت"
              onPress={machine.skipRest}
              style={{ flex: 1.4 }}
              icon={SkipForward}
            />
          </View>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{
            padding: theme.spacing.lg,
            paddingBottom: theme.spacing["3xl"],
            gap: theme.spacing.lg,
          }}
          showsVerticalScrollIndicator={false}
        >
          {currentExercise ? (
            <>
              <ExerciseStage
                key={currentExercise.exerciseId}
                name={currentExercise.name}
                image={currentExercise.frames[0]}
                timerLabel={
                  currentExercise.durationSeconds ? formatClock(state.workRemaining) : null
                }
                timerRunning={state.running}
                onPress={() => setGuideOpen(true)}
              />

              <View style={{ gap: 6 }}>
                <AppText variant="title" weight="extrabold" numberOfLines={2}>
                  {currentExercise.name}
                </AppText>
                {currentSuperset ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                    <Badge
                      label={`${currentSuperset.label} · ${currentSuperset.letter}`}
                      tone="primary"
                      icon={<Link2 size={11} color={theme.colors.brandInk} strokeWidth={2.2} />}
                    />
                    {state.restSkipped && nextSuperset ? (
                      <Badge
                        label={`${nextSuperset.label} · ${nextSuperset.letter}`}
                        tone="info"
                        icon={<Link2 size={10} color={theme.colors.info} strokeWidth={2.2} />}
                      />
                    ) : null}
                  </View>
                ) : null}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <MetaChip label={`ست ${toPersianDigits(machine.currentStep?.setNumber ?? 1)} از ${toPersianDigits(currentExercise.targetSets)}`} />
                  {currentSuperset ? (
                    <MetaChip
                      label={`دور ${toPersianDigits(machine.currentStep?.setNumber ?? 1)} از ${toPersianDigits(currentRounds)}`}
                    />
                  ) : null}
                  <MetaChip label={repsTargetLabel(currentExercise)} />
                  {currentExercise.weightKg ? (
                    <MetaChip label={`${toPersianDigits(currentExercise.weightKg)} کیلوگرم`} />
                  ) : null}
                  {currentExercise.previousWeightKg ? (
                    <MetaChip label={`سری قبل: ${toPersianDigits(currentExercise.previousWeightKg)} کیلوگرم`} />
                  ) : null}
                  {currentExercise.restSeconds ? (
                    <MetaChip label={`استراحت ${formatRest(currentExercise.restSeconds)}`} />
                  ) : null}
                </View>
                {currentExercise.instructions ? (
                  <AppText variant="caption" tone="secondary" style={{ marginTop: 2 }}>
                    {currentExercise.instructions}
                  </AppText>
                ) : null}
              </View>

              {currentExercise.durationSeconds ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button
                    label={state.running ? "توقف" : "شروع زمان‌سنج"}
                    variant="secondary"
                    onPress={machine.toggleTimer}
                    style={{ flex: 1 }}
                    icon={Timer}
                  />
                  <Button label="از نو" variant="ghost" onPress={machine.resetTimer} style={{ flex: 1 }} />
                </View>
              ) : (
                <Card style={{ gap: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <AppText variant="body" weight="medium">
                      تکرار انجام‌شده
                    </AppText>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                      <IconButton icon={Minus} label="کاهش تکرار" onPress={() => machine.adjustReps(-1)} />
                      <AppText variant="title" numeric style={{ minWidth: 34, textAlign: "center" }}>
                        {toPersianDigits(machine.currentReps)}
                      </AppText>
                      <IconButton icon={Plus} label="افزایش تکرار" onPress={() => machine.adjustReps(1)} />
                    </View>
                  </View>

                  <View style={{ height: 1, backgroundColor: theme.colors.border }} />

                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <View style={{ gap: 2 }}>
                      <AppText variant="body" weight="medium">
                        وزن (کیلوگرم)
                      </AppText>
                      {currentExercise.previousWeightKg ? (
                        <AppText variant="caption" tone="muted">
                          سری قبل: {toPersianDigits(currentExercise.previousWeightKg)} کیلوگرم
                        </AppText>
                      ) : null}
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <IconButton icon={Minus} label="کاهش وزن" onPress={() => machine.adjustWeight(-2.5)} />
                      <TextInput
                        value={machine.currentWeight > 0 ? String(machine.currentWeight) : ""}
                        onChangeText={(text) => {
                          const cleaned = text.replace(/[^0-9.]/g, "");
                          const num = parseFloat(cleaned);
                          machine.setWeight(isNaN(num) ? 0 : num);
                        }}
                        keyboardType="decimal-pad"
                        placeholder="۰"
                        placeholderTextColor={theme.colors.textMuted}
                        style={{
                          minWidth: 54,
                          height: 38,
                          borderRadius: theme.radius.md,
                          borderWidth: 1,
                          borderColor: theme.colors.borderStrong,
                          backgroundColor: theme.colors.surface,
                          color: theme.colors.text,
                          textAlign: "center",
                          fontWeight: "700",
                          fontSize: 16,
                          paddingHorizontal: 8,
                        }}
                      />
                      <IconButton icon={Plus} label="افزایش وزن" onPress={() => machine.adjustWeight(2.5)} />
                    </View>
                  </View>
                </Card>
              )}

              <Button
                label="انجام دادم"
                size="lg"
                icon={Check}
                onPress={handleConfirm}
                fullWidth
              />

              <View style={{ flexDirection: "row", gap: 8 }}>
                <Button
                  label="حرکت قبل"
                  variant="ghost"
                  onPress={machine.previous}
                  disabled={state.stepIndex === 0}
                  style={{ flex: 1 }}
                />
                <Button
                  label="رد کردن این ست"
                  variant="secondary"
                  onPress={machine.skipSet}
                  style={{ flex: 1.2 }}
                />
              </View>
            </>
          ) : (
            <ErrorState title="حرکتی برای نمایش نیست" message="این روز تمرینی خالی است." />
          )}
        </ScrollView>
      )}

      {/* Jump list — one row per exercise, with its set count. */}
      <Sheet visible={listOpen} onClose={() => setListOpen(false)} title="حرکات این جلسه">
        <View style={{ gap: 6 }}>
          {exercises.map((exercise, index) => {
            const done = state.steps
              .filter((step) => step.exerciseIndex === index)
              .every((step) => state.completed[`${step.exerciseIndex}:${step.setNumber}`]);
            const groupBadge = supersetBadgeAt(index);
            return (
              <Card
                key={`${exercise.exerciseId}-${index}`}
                padded={false}
                onPress={() => {
                  setListOpen(false);
                  machine.jumpToExercise(index);
                }}
                style={{ padding: theme.spacing.md }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Dumbbell size={16} color={done ? theme.colors.success : theme.colors.textMuted} strokeWidth={2} />
                  <View style={{ flex: 1 }}>
                    <AppText variant="body" weight="medium" numberOfLines={1}>
                      {exercise.name}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {toPersianDigits(exercise.targetSets)} ست · {repsTargetLabel(exercise)}
                    </AppText>
                  </View>
                  {groupBadge ? (
                    <Badge
                      label={`${groupBadge.label} · ${groupBadge.letter}`}
                      tone="primary"
                      icon={<Link2 size={10} color={theme.colors.brandInk} strokeWidth={2.2} />}
                    />
                  ) : null}
                  {done ? <Badge label="تمام" tone="success" /> : null}
                  <ChevronRight size={16} color={theme.colors.textMuted} strokeWidth={2} />
                </View>
              </Card>
            );
          })}
        </View>
      </Sheet>

      {/* Mid-workout Exercise Guide Sheet */}
      <ExerciseGuideSheet
        visible={guideOpen}
        onClose={() => setGuideOpen(false)}
        exercise={currentExercise}
        usingPack={usingPack}
        online={online}
      />

      {planName ? (
        <View style={{ paddingHorizontal: theme.spacing.lg, paddingBottom: 2 }}>
          <AppText variant="overline" tone="muted" center>
            {planName}
            {date ? ` · ${toPersianDigits(date)}` : ""}
          </AppText>
        </View>
      ) : null}
    </View>
  );
}

/**
 * The stage.
 *
 * Square artwork with the dataset's own light backdrop; when the catalogue has
 * no image for a movement the panel says so instead of showing a broken box —
 * the workout continues either way.
 */
function ExerciseStage({
  name,
  image,
  timerLabel,
  timerRunning,
  onPress,
}: {
  name: string;
  image?: string;
  timerLabel: string | null;
  timerRunning: boolean;
  onPress?: () => void;
}) {
  const theme = useTheme();
  const [imageFailed, setImageFailed] = useState(false);
  const resolved = Boolean(image) && !imageFailed;
  return (
    <Pressable
      testID="exercise-stage"
      accessibilityRole="button"
      accessibilityLabel={`راهنمای حرکت: ${name}`}
      onPress={onPress}
      style={{
        width: "100%",
        aspectRatio: 1,
        maxHeight: 380,
        borderRadius: theme.radius.lg,
        overflow: "hidden",
        backgroundColor: theme.colors.surfaceSubtle,
        borderWidth: 1,
        borderColor: theme.colors.border,
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {resolved ? (
        <Image
          source={{ uri: image }}
          style={{ width: "100%", height: "100%" }}
          contentFit="contain"
          transition={160}
          cachePolicy="memory-disk"
          onError={(event) => {
            // Offline the URL may be unreachable even though it is stored:
            // fall back to the same placeholder as an exercise without art.
            // `info`, not `warn`: in a gym this is the normal state, and a
            // warning badge over the runner would obscure the controls.
            setImageFailed(true);
            if (__DEV__) console.info("[stage] image unavailable", image, event?.error);
          }}
        />
      ) : (
        <View style={{ alignItems: "center", gap: 8, padding: theme.spacing.lg }}>
          <Dumbbell size={44} color={theme.colors.borderStrong} strokeWidth={1.6} />
          <AppText variant="caption" tone="muted" center>
            {imageFailed ? "تصویر در دسترس نیست" : "تصویری برای این حرکت ثبت نشده است"}
          </AppText>
        </View>
      )}

      {timerLabel ? (
        <View
          style={{
            position: "absolute",
            top: 12,
            left: 12,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 10,
            paddingVertical: 6,
            borderRadius: theme.radius.full,
            backgroundColor: timerRunning ? theme.colors.primary : theme.colors.inverseSurface,
          }}
        >
          <Timer size={13} color={theme.colors.onPrimary} strokeWidth={2.2} />
          <AppText variant="caption" weight="bold" numeric style={{ color: theme.colors.onPrimary }}>
            {timerLabel}
          </AppText>
        </View>
      ) : null}

      <View
        style={{
          position: "absolute",
          bottom: 10,
          right: 12,
          paddingHorizontal: 8,
          paddingVertical: 3,
          borderRadius: theme.radius.full,
          backgroundColor: "rgba(11,15,20,0.55)",
        }}
      >
        <AppText variant="overline" style={{ color: "#F9FAFB" }} numberOfLines={1}>
          {name}
        </AppText>
      </View>
    </Pressable>
  );
}
