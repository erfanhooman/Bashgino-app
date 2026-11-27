import { router, useLocalSearchParams } from "expo-router";
import { useMutation, useQuery } from "@tanstack/react-query";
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
import { randomUUID } from "expo-crypto";

import { OfflineStatusLine } from "@/components/offline/OfflineStatus";
import { Button, IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ErrorState, LoadingBlock, ProgressBar } from "@/components/ui/layout";
import { Dialog, Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, MetaChip } from "@/components/ui/surface";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { MuscleHeatmap } from "@/components/workout/MuscleHeatmap";
import { RestRing } from "@/components/workout/RestRing";
import { DurationField } from "@/features/workout/DurationField";
import { buildCompleteWorkoutPayload } from "@/features/workout/completePayload";
import {
  MANUAL_DURATION_RANGE_MESSAGE,
  manualDurationError,
  type ManualDuration,
} from "@/features/workout/manualDuration";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useOfflineWorkoutDay } from "@/hooks/useOfflineWorkout";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { useSessionMachine, type SessionSeed } from "@/hooks/useSessionMachine";
import { ApiError } from "@/services/api/client";
import { normalizeExerciseDetail } from "@/services/api/exerciseDetail";
import { completeWorkout, getExerciseDetail } from "@/services/api/endpoints";
import { OFFLINE_BADGE, OFFLINE_QUEUED_LABEL, OFFLINE_SAVE_MESSAGE } from "@/services/offline/copy";
import { isOnlineNow } from "@/services/offline/network";
import { enqueueWorkoutSubmission } from "@/services/offline/outbox";
import type { OfflinePackDocument } from "@/services/offline/pack";
import { qk, queryClient } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import {
  activeSupersetGroups,
  buildSteps,
  decodeDone,
  encodeDone,
  firstStepIndexOf,
  formatRest,
  supersetLetter,
  supersetPositionOf,
  toPersianDigits,
  type FlowExercise,
  type FlowStep,
} from "@bashgino/domain";
import type { CompleteWorkoutPayload, TrainingPlanDay as ApiPlanDay } from "@bashgino/types";

/**
 * `start` param (card #47, same wire format as the web): `auto` = first
 * incomplete step, `ex:<index>` = an explicit start-at-exercise that wins even
 * when that exercise is already done. Anything else falls back to `auto`.
 */
function explicitStartStepIndex(start: string | undefined, steps: FlowStep[]): number | null {
  const explicit = start ? /^ex:(\d+)$/.exec(start) : null;
  if (!explicit) return null;
  return firstStepIndexOf(steps, Number(explicit[1]));
}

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
  repsPerSet?: number[] | null;
  reps: string;
}): string {
  if (exercise.durationSeconds) {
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
 * Persian muscle label for the guide's tag row. The dataset's translation is
 * authoritative; the canonical (English) name is only a fallback for rows that
 * have not been localised yet — same rule as the builder's detail sheet.
 */
function muscleLabel(muscle: { localized_name_fa?: string | null; canonical_name: string }): string {
  return muscle.localized_name_fa || muscle.canonical_name;
}

/**
 * Guided workout.
 *
 * Three phases, no chrome: work → rest → finish. The stage is artwork first and
 * text second, because a trainee mid-set looks at the picture, not the sentence.
 * Android's back button asks before abandoning a session that already has logged
 * sets.
 */
export default function SessionScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const params = useLocalSearchParams<{
    dayId: string;
    date?: string;
    done?: string;
    start?: string;
    sid?: string;
  }>();
  const query = useOfflineWorkoutDay(orgId, params.dayId, params.date);

  const ids = useMemo(
    () => (query.data?.day.exercises ?? []).map((exercise) => exercise.exercise),
    [query.data],
  );
  const catalogue = useExerciseCatalogueSlice(ids);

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
    <SessionRunner
      orgId={orgId as string}
      day={query.data.day}
      planName={query.data.plan?.name ?? ""}
      date={params.date}
      done={params.done}
      start={params.start}
      sid={params.sid}
      images={{
        ...(query.pack?.catalogue.images ?? {}),
        ...(catalogue.data?.images ?? {}),
      }}
      names={{
        ...(query.pack?.catalogue.names ?? {}),
        ...(catalogue.data?.names ?? {}),
      }}
      pack={query.pack}
      packStale={query.packStale}
      usingPack={query.isOfflineFallback}
    />
  );
}

function SessionRunner({
  orgId,
  day,
  planName,
  date,
  done,
  start,
  sid,
  images,
  names,
  pack,
  packStale,
  usingPack,
}: {
  orgId: string;
  day: ApiPlanDay;
  planName: string;
  date?: string;
  done?: string;
  start?: string;
  sid?: string;
  images: Record<string, string>;
  names: Record<string, string>;
  pack: OfflinePackDocument | null;
  packStale: boolean;
  usingPack: boolean;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { show } = useSnackbar();

  const exercises = useMemo<FlowExercise[]>(
    () =>
      day.exercises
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
          restSeconds: exercise.rest_interval_seconds ?? 0,
          instructions: exercise.coach_instructions ?? "",
          weightKg: exercise.target_weight_kg ?? null,
          previousWeightKg: exercise.previous_actual_weight_kg ?? null,
        })),
    // The artwork map arrives after the first render; rebuilding the list is
    // safe because `createSession` only reads it on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [day.id, images, names],
  );

  const steps = useMemo(() => buildSteps(exercises), [exercises]);
  // One code path for every entry: the URL seed is decoded against the current
  // prescription, then handed to the hook where `createSession` + `jumpTo`
  // apply it once. `start=ex:i` wins over the automatic first-incomplete step.
  const seed = useMemo<SessionSeed | undefined>(() => {
    const initialCompleted = decodeDone(done, exercises);
    const explicitIndex = explicitStartStepIndex(start, steps);
    if (Object.keys(initialCompleted).length === 0 && explicitIndex === null) {
      return undefined;
    }
    return {
      initialCompleted,
      ...(explicitIndex === null ? {} : { initialStepIndex: explicitIndex }),
    };
  }, [done, start, exercises, steps]);

  const machine = useSessionMachine(exercises, seed);
  const [notes, setNotes] = useState("");
  /**
   * Manual duration (card #51): null = let the server derive it from the
   * timestamps. The field starts empty on purpose — pre-filling it would turn
   * every stopwatch session into a hand-logged one.
   */
  const [durationMinutes, setDurationMinutes] = useState<ManualDuration>(null);
  const [offlineQueued, setOfflineQueued] = useState(false);
  /**
   * Carried `sid` (card #47): one UUID per logical attempt, generated on the
   * first submit/exit and reused by every retry and offline buffer. A fresh
   * UUID per mount would look like a second session to the backend.
   */
  const sessionUuidRef = useRef<string | null>(sid ?? null);

  useEffect(() => {
    if (sid) sessionUuidRef.current = sid;
  }, [sid]);

  const ensureSessionUuid = () => {
    if (!sessionUuidRef.current) sessionUuidRef.current = randomUUID();
    return sessionUuidRef.current;
  };
  const [exitOpen, setExitOpen] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [guideOpen, setGuideOpen] = useState(false);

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

  const { state, currentExercise } = machine;
  const phase = state.phase;
  const online = useOnlineStatus();

  /**
   * Guide detail (card #48): fetched only while the sheet is open, cached for
   * an hour. The sheet stays usable when the call fails — the prescription and
   * coach instructions are already in the plan payload.
   */
  const guideExerciseId = guideOpen ? currentExercise?.exerciseId ?? null : null;
  const guideDetail = useQuery({
    queryKey: ["exercise-detail", guideExerciseId],
    queryFn: () => getExerciseDetail(guideExerciseId as string),
    enabled: Boolean(guideExerciseId),
    staleTime: 60 * 60_000,
    retry: 1,
  });
  const guide = useMemo(
    () => (guideDetail.data ? normalizeExerciseDetail(guideDetail.data) : null),
    [guideDetail.data],
  );

  // Airplane mode: TanStack pauses the request (or it fails with status 0) and
  // the pack is the only source. Never wait on a figure that cannot arrive.
  const guideOffline =
    usingPack &&
    (!online || (guideDetail.error instanceof ApiError && guideDetail.error.status === 0));
  const guideImage = currentExercise?.frames?.[0] ?? guide?.mediaUrls[0] ?? null;
  const guideHasMuscleIds = Boolean(
    guide && (guide.primaryIds.length > 0 || guide.secondaryIds.length > 0),
  );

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

  const buildPayload = (clientSessionUuid: string): CompleteWorkoutPayload =>
    buildCompleteWorkoutPayload({
      clientSessionUuid,
      planDayId: day.id,
      startedAt: machine.state.startedAt,
      completedAt: new Date().toISOString(),
      durationMinutes,
      notes,
      sets: machine.log.map((set) => ({
        exercise_id: set.exercise_id,
        set_number: set.set_number,
        actual_reps: set.actual_reps,
        actual_weight_kg: set.actual_weight_kg,
        actual_duration_seconds: set.actual_duration_seconds,
        is_completed: true,
      })),
    });

  /**
   * Option B: buffer the exact payload and say so. The card's bilingual sentence
   * is shown as an error toast — a success toast here would be a lie.
   */
  const bufferOffline = (payload: CompleteWorkoutPayload) => {
    void enqueueWorkoutSubmission({ orgId, payload })
      .then(() => {
        setOfflineQueued(true);
        show(OFFLINE_SAVE_MESSAGE, "error");
      })
      .catch(() => {
        show("ذخیره آفلاین انجام نشد. دوباره تلاش کنید.", "error");
      });
  };

  const save = useMutation({
    mutationFn: (payload: CompleteWorkoutPayload) => completeWorkout(orgId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.sessions(orgId) });
      void queryClient.invalidateQueries({ queryKey: qk.today(orgId, date ?? "") });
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

  const submit = () => {
    const payload = buildPayload(ensureSessionUuid());
    if (!isOnlineNow()) {
      bufferOffline(payload);
      return;
    }
    save.mutate(payload);
  };

  const progressPct = state.steps.length ? (machine.completedCount / state.steps.length) * 100 : 0;
  /** What "auto" would currently produce, for the field's hint only. */
  const autoMinutes =
    machine.elapsedSeconds >= 60 ? Math.round(machine.elapsedSeconds / 60) : null;
  const durationInvalid = manualDurationError(durationMinutes) !== null;

  /**
   * Leave the runner for the checklist without submitting (card #47). The
   * confirmed union and the same sid travel in the URL, so opening the day
   * again resumes at the first incomplete set within the same logical attempt.
   */
  const exitToChecklist = () => {
    const doneParam = encodeDone(machine.state.completed);
    const sidParam = ensureSessionUuid();
    const queryString = [
      date ? `date=${encodeURIComponent(date)}` : "",
      doneParam ? `done=${encodeURIComponent(doneParam)}` : "",
      `sid=${encodeURIComponent(sidParam)}`,
    ]
      .filter(Boolean)
      .join("&");
    router.replace(`/workout/${day.id}?${queryString}` as never);
  };

  const requestExit = () => {
    // A buffered session is already safe; do not offer to "save" it twice.
    if (offlineQueued) {
      router.replace("/workout" as never);
      return;
    }
    if (machine.completedCount > 0) setExitOpen(true);
    else router.back();
  };

  // Android's back gesture is an exit too: route it through the same checkpoint
  // instead of popping the screen and dropping the carried union (card #47).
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
        <IconButton icon={X} label="بستن جلسه" onPress={requestExit} />
        <View style={{ flex: 1, alignItems: "center" }}>
          <AppText variant="caption" weight="semibold">
            {phase === "rest"
              ? "استراحت"
              : phase === "finish"
                ? "پایان جلسه"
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

      <View style={{ paddingHorizontal: theme.spacing.lg }}>
        <ProgressBar value={progressPct} />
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
            <AppText variant="title">جلسه تمام شد</AppText>
            <AppText variant="caption" tone="secondary" center>
              {toPersianDigits(machine.completedCount)} از {toPersianDigits(state.steps.length)} ست ثبت شد ·
              زمان {formatClock(machine.elapsedSeconds)}
            </AppText>
          </Card>

          {machine.completedCount === 0 ? (
            <Card style={{ gap: 4 }}>
              <AppText variant="caption" tone="warning">
                هیچ ستی ثبت نشده است؛ با ثبت، جلسه خالی در تاریخچه ساخته نمی‌شود.
              </AppText>
            </Card>
          ) : null}

          {/* Manual duration (card #51): optional, empty means "derive". */}
          <Card style={{ gap: 10 }}>
            <DurationField
              value={durationMinutes}
              onChange={setDurationMinutes}
              autoMinutes={autoMinutes}
            />
          </Card>

          <Input
            label="یادداشت جلسه (اختیاری)"
            placeholder="مثلاً: وزنه‌ها سبک بود، ست آخر سنگین‌تر"
            value={notes}
            onChangeText={setNotes}
            multiline
            numberOfLines={3}
          />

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
            </Card>
          ) : null}

          <Button
            label={offlineQueued ? OFFLINE_QUEUED_LABEL : "ثبت و پایان"}
            size="lg"
            loading={save.isPending}
            disabled={machine.completedCount === 0 || offlineQueued || durationInvalid}
            onPress={submit}
          />
          {offlineQueued ? (
            <Button
              label="بازگشت"
              variant="secondary"
              onPress={() => router.replace("/workout" as never)}
            />
          ) : (
            <Button label="بازگشت بدون ثبت" variant="secondary" onPress={requestExit} />
          )}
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
                    {state.restSkipped ? (
                      <Badge label="بدون استراحت · ادامه سوپرست" tone="info" />
                    ) : null}
                  </View>
                ) : null}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                  <MetaChip label={`ست ${toPersianDigits(machine.currentStep?.setNumber ?? 1)} از ${toPersianDigits(currentExercise.targetSets)}`} />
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

      <Dialog
        visible={exitOpen}
        title="خروج از جلسه؟"
        message="ست‌های تأییدشده برای این جلسه در فهرست حفظ می‌شوند؛ ثبت نهایی هنوز انجام نشده است."
        confirmLabel="خروج به فهرست"
        cancelLabel="ادامه تمرین"
        onCancel={() => setExitOpen(false)}
        onConfirm={() => {
          setExitOpen(false);
          exitToChecklist();
        }}
      />

      {/* Mid-workout Exercise Guide Sheet */}
      <Sheet
        visible={guideOpen}
        onClose={() => setGuideOpen(false)}
        title={currentExercise?.name ?? "راهنمای حرکت"}
        description={currentExercise?.canonicalName ?? undefined}
      >
        <View style={{ gap: theme.spacing.md, alignItems: "center" }}>
          {guideDetail.isLoading && !guideOffline ? (
            <LoadingBlock label="در حال دریافت جزئیات حرکت…" />
          ) : null}
          {guideDetail.isError && !guideOffline ? (
            <AppText variant="caption" tone="muted" center>
              جزئیات کامل در دسترس نیست؛ تمرین را ادامه دهید.
            </AppText>
          ) : null}
          {guideImage ? (
            <Image
              source={{ uri: guideImage }}
              style={{
                width: "100%",
                height: 180,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.surfaceSubtle,
              }}
              contentFit="contain"
            />
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, width: "100%" }}>
            {currentExercise?.targetSets ? (
              <MetaChip label={`${toPersianDigits(currentExercise.targetSets)} ست`} />
            ) : null}
            {currentExercise?.reps ? (
              <MetaChip label={repsTargetLabel(currentExercise)} />
            ) : null}
            {currentExercise?.restSeconds ? (
              <MetaChip label={`استراحت ${formatRest(currentExercise.restSeconds)}`} />
            ) : null}
          </View>

          {/* Muscle tags — the figure below paints the same primary-wins set. */}
          {guide && (guide.primaryMuscles.length > 0 || guide.secondaryMuscles.length > 0) ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, width: "100%" }}>
              {guide.primaryMuscles.map((muscle) => (
                <Badge
                  key={`primary-${muscle.id}`}
                  label={`عضله اصلی: ${muscleLabel(muscle)}`}
                  tone="primary"
                />
              ))}
              {guide.secondaryMuscles.map((muscle) => (
                <Badge
                  key={`secondary-${muscle.id}`}
                  label={`عضله کمکی: ${muscleLabel(muscle)}`}
                  tone="neutral"
                />
              ))}
            </View>
          ) : null}

          {/* Path-free for custom exercises (no heatmap ids) and offline. */}
          {guideOpen && guide && guideHasMuscleIds && !guideOffline ? (
            <MuscleHeatmap primaryIds={guide.primaryIds} secondaryIds={guide.secondaryIds} />
          ) : null}

          {guideOffline ? (
            <View
              style={{
                width: "100%",
                flexDirection: "row",
                alignItems: "center",
                gap: 6,
              }}
            >
              <Badge label={OFFLINE_BADGE} tone="warning" />
              <AppText variant="caption" tone="muted" style={{ flex: 1 }}>
                جزئیات عضلانی در حالت آفلاین در دسترس نیست؛ تمرین را ادامه دهید.
              </AppText>
            </View>
          ) : null}

          {currentExercise?.instructions ? (
            <Card style={{ width: "100%", gap: 6 }}>
              <AppText variant="caption" weight="bold" tone="brand">
                توصیه‌های مربی:
              </AppText>
              <AppText variant="caption" tone="secondary">
                {currentExercise.instructions}
              </AppText>
            </Card>
          ) : null}
          <Button label="متوجه شدم" fullWidth onPress={() => setGuideOpen(false)} />
        </View>
      </Sheet>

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
      {image && !imageFailed ? (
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
