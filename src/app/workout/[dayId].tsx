import { router, useLocalSearchParams } from "expo-router";
import { randomUUID } from "expo-crypto";
import { CheckCircle2, Circle, Play, Timer } from "lucide-react-native";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { OfflineStatusLine } from "@/components/offline/OfflineStatus";
import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Badge, Card, Divider, MetaChip } from "@/components/ui/surface";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useOfflineWorkoutDay, usePendingWorkout } from "@/hooks/useOfflineWorkout";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import {
  buildSteps,
  completedFromExerciseIds,
  decodeDone,
  encodeDone,
  exerciseProgressFromCompleted,
  formatJalaliDate,
  formatRest,
  stepKey,
  toPersianDigits,
  type FlowExercise,
} from "@bashgino/domain";

/** The logged set shape the day endpoint returns (the flat summary omits it). */
interface LoggedSetRow {
  exercise: string;
  set_number: number;
  is_completed: boolean;
}

/**
 * Session overview — what the coach prescribed, before it starts.
 *
 * The checklist (card #47) is the pre-submit truth: a tick means "this exercise
 * was done", which expands to every one of its sets before the runner opens.
 * Once a session exists for this day and date — or a submission is queued — the
 * page is read-only: re-entering a completed workout must not silently create a
 * second log.
 */
export default function WorkoutDayScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const params = useLocalSearchParams<{
    dayId: string;
    date?: string;
    done?: string;
    sid?: string;
  }>();
  const dayId = params.dayId;
  const date = params.date;
  const query = useOfflineWorkoutDay(orgId, dayId, date);
  const exerciseIds = (query.data?.day.exercises ?? []).map((exercise) => exercise.exercise);
  const catalogue = useExerciseCatalogueSlice(exerciseIds);

  const detail = query.data;
  const day = detail?.day;
  // The day endpoint's compact session payload has no `status`; its presence is
  // the same "logged" signal the web overview uses.
  const alreadyLogged = Boolean(detail?.session);
  const queued = usePendingWorkout(orgId, dayId);
  // A pending offline submission is not "logged" server-side yet, but offering
  // "start" again would create a second session under a different UUID.
  const locked = alreadyLogged || queued;

  // Offline the live query is paused, so the pack is the only source. Wait for
  // that read instead of declaring the session missing on the first frame.
  const waitingForPack = !detail && !query.isError && !query.packLoaded;

  // One ordering for both surfaces: the runner sorts by `order_index`, and the
  // `done` codec is index-based, so the checklist must use the same list.
  const rows = useMemo(
    () => (day?.exercises ?? []).slice().sort((a, b) => a.order_index - b.order_index),
    [day],
  );
  const packNames = query.pack?.catalogue.names;
  const catalogueNames = catalogue.data?.names;
  const names = useMemo(
    () => ({ ...(packNames ?? {}), ...(catalogueNames ?? {}) }),
    [packNames, catalogueNames],
  );
  const flowExercises = useMemo<FlowExercise[]>(
    () =>
      rows.map((exercise) => ({
        exerciseId: exercise.exercise,
        name: names[exercise.exercise] ?? exercise.exercise_name,
        canonicalName: exercise.exercise_name,
        frames: [],
        targetSets: exercise.target_sets,
        reps: exercise.target_reps,
        repsPerSet: Array.isArray(exercise.target_reps_per_set)
          ? [...exercise.target_reps_per_set]
          : null,
        supersetGroup: exercise.superset_group ?? null,
        durationSeconds: exercise.target_duration_seconds ?? null,
        restSeconds: exercise.rest_interval_seconds ?? 0,
        instructions: exercise.coach_instructions ?? "",
        weightKg: exercise.target_weight_kg ?? null,
        previousWeightKg: exercise.previous_actual_weight_kg ?? null,
      })),
    [rows, names],
  );
  const steps = useMemo(() => buildSteps(flowExercises), [flowExercises]);

  // A logged session's per-set rows seed the read-only badges, so a partial
  // exercise reads "۱/۳" instead of claiming it was finished.
  const loggedSets = useMemo<LoggedSetRow[]>(() => {
    const raw = (detail?.session as unknown as { sets?: LoggedSetRow[] } | null | undefined)
      ?.sets;
    return Array.isArray(raw) ? raw : [];
  }, [detail]);
  const loggedCompleted = useMemo(() => {
    const byExercise = new Map<string, number>();
    flowExercises.forEach((exercise, index) => {
      if (!byExercise.has(exercise.exerciseId)) byExercise.set(exercise.exerciseId, index);
    });
    const completed: Record<string, true> = {};
    for (const set of loggedSets) {
      if (!set.is_completed) continue;
      const index = byExercise.get(set.exercise);
      if (index === undefined) continue;
      const key = `${index}:${set.set_number}`;
      if (steps.some((step) => stepKey(step) === key)) completed[key] = true;
    }
    return completed;
  }, [flowExercises, loggedSets, steps]);

  // Checklist state is step-level: a tick expands to all of the exercise's
  // sets, while a partial resume keeps the sets that were confirmed in the
  // runner (the row simply renders unchecked until all of them are done).
  const [doneKeys, setDoneKeys] = useState<Record<string, true>>({});
  const seededRef = useRef<string | null>(null);
  const sidRef = useRef<string | null>(params.sid ?? null);

  useEffect(() => {
    if (!day) return;
    const marker = `${day.id}|${date ?? ""}|${params.done ?? ""}`;
    if (seededRef.current === marker) return;
    seededRef.current = marker;
    setDoneKeys(decodeDone(params.done, flowExercises));
  }, [day, date, params.done, flowExercises]);

  useEffect(() => {
    if (params.sid) sidRef.current = params.sid;
  }, [params.sid]);

  const progressAt = (index: number) =>
    alreadyLogged
      ? exerciseProgressFromCompleted(steps, loggedCompleted, index)
      : exerciseProgressFromCompleted(steps, doneKeys, index);
  const doneCount = flowExercises.reduce(
    (total, _exercise, index) => total + (progressAt(index).state === "done" ? 1 : 0),
    0,
  );

  if (query.isLoading || waitingForPack) {
    return (
      <AppScreen showHeader={false}>
        <SkeletonCard rows={4} />
      </AppScreen>
    );
  }

  if (!day) {
    return (
      <AppScreen showHeader={false}>
        <OfflineStatusLine pack={query.pack} stale={query.packStale} usingPack />
        <ErrorState message="این جلسه بارگذاری نشد." onRetry={() => void query.refetch()} />
        <Button label="بازگشت" variant="secondary" onPress={() => router.back()} />
      </AppScreen>
    );
  }

  const toggleDone = (index: number) => {
    const exercise = flowExercises[index];
    if (!exercise) return;
    setDoneKeys((current) => {
      const own = completedFromExerciseIds([exercise.exerciseId], flowExercises, steps);
      const progress = exerciseProgressFromCompleted(steps, current, index);
      const next = { ...current };
      if (progress.state === "done") {
        for (const key of Object.keys(own)) delete next[key];
      } else {
        Object.assign(next, own);
      }
      return next;
    });
  };

  const startSession = () => {
    // One sid per logical attempt: generated on the first Start and carried
    // through every exit/resume hop so a resubmit dedupes server-side.
    const sid = sidRef.current ?? randomUUID();
    sidRef.current = sid;
    const done = encodeDone(doneKeys);
    // The wire shape is the web's: `done` is always present (possibly empty),
    // then the start mode and the attempt id.
    const queryString = [
      date ? `date=${encodeURIComponent(date)}` : "",
      `done=${encodeURIComponent(done)}`,
      "start=auto",
      `sid=${encodeURIComponent(sid)}`,
    ]
      .filter(Boolean)
      .join("&");
    router.push(`/session/${day.id}?${queryString}` as never);
  };

  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      contentContainerStyle={{ gap: theme.spacing.lg }}
    >
      <View style={{ gap: 6 }}>
        <Button
          label="بازگشت"
          variant="ghost"
          size="sm"
          onPress={() => router.back()}
          style={{ alignSelf: "flex-start" }}
        />
        <AppText variant="display" weight="extrabold">
          {day.name}
        </AppText>
        <AppText variant="caption" tone="secondary">
          {detail?.plan.name ?? "برنامه تمرینی"}
          {date ? ` · ${formatJalaliDate(date, { format: "full" })}` : ""}
        </AppText>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
          <MetaChip label={`${toPersianDigits(day.exercises.length)} حرکت`} />
          <MetaChip
            label={`${toPersianDigits(
              day.exercises.reduce((total, exercise) => total + (exercise.target_sets || 0), 0),
            )} ست`}
          />
          {queued ? <Badge label="در صف ارسال" tone="warning" /> : null}
          {alreadyLogged ? <Badge label="ثبت‌شده" tone="success" /> : null}
        </View>
        <OfflineStatusLine
          pack={query.pack}
          stale={query.packStale}
          usingPack={query.isOfflineFallback}
        />
        {queued ? (
          <AppText variant="caption" tone="warning">
            این جلسه آفلاین ثبت شده و با اتصال مجدد خودکار ارسال می‌شود.
          </AppText>
        ) : null}
      </View>

      <View style={{ gap: theme.spacing.sm }}>
        {rows.length > 0 ? (
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 8,
              paddingHorizontal: 2,
            }}
          >
            <AppText variant="caption" tone="secondary">
              {locked ? "وضعیت ثبت‌شده این جلسه" : "هر حرکتی را که انجام دادی علامت بزن"}
            </AppText>
            {!locked ? (
              <AppText variant="overline" tone="muted" numeric>
                {toPersianDigits(doneCount)} از {toPersianDigits(rows.length)}
              </AppText>
            ) : null}
          </View>
        ) : null}
        {rows.map((exercise, index) => {
          const timed = Boolean(exercise.target_duration_seconds);
          // Pyramid/variable scheme (card #43): the overview lists every set's
          // target. Timed rows keep the countdown value and never show reps.
          const perSet = Array.isArray(exercise.target_reps_per_set)
            ? exercise.target_reps_per_set.filter(
                (target) => Number.isInteger(target) && target >= 1 && target <= 999,
              )
            : [];
          const repsLabel = perSet.length
            ? `${ltrIsolate(perSet.map((target) => toPersianDigits(target)).join(" · "))} تکرار`
            : `${toPersianDigits(exercise.target_reps)} تکرار`;
          const progress = progressAt(index);
          const done = progress.state === "done";
          return (
            <Card key={exercise.id} style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                <View
                  style={{
                    width: 26,
                    height: 26,
                    borderRadius: 13,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: theme.colors.primarySubtle,
                  }}
                >
                  <AppText variant="overline" weight="bold" numeric style={{ color: theme.colors.brandInk }}>
                    {toPersianDigits(index + 1)}
                  </AppText>
                </View>
                <View style={{ flex: 1, gap: 3 }}>
                  <AppText variant="body" weight="semibold">
                    {names[exercise.exercise] ?? exercise.exercise_name}
                  </AppText>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                    <AppText variant="caption" tone="secondary">
                      {toPersianDigits(exercise.target_sets)} ست •{" "}
                      {timed
                        ? `${toPersianDigits(exercise.target_duration_seconds ?? 0)} ثانیه`
                        : repsLabel}
                    </AppText>
                    {exercise.rest_interval_seconds ? (
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                        <Timer size={12} color={theme.colors.textMuted} strokeWidth={2} />
                        <AppText variant="caption" tone="muted">
                          استراحت {formatRest(exercise.rest_interval_seconds)}
                        </AppText>
                      </View>
                    ) : null}
                  </View>
                  {exercise.coach_instructions ? (
                    <>
                      <Divider style={{ marginVertical: 6 }} />
                      <AppText variant="caption" tone="secondary">
                        {exercise.coach_instructions}
                      </AppText>
                    </>
                  ) : null}
                </View>
                {!locked ? (
                  // Tick expands to every set of the exercise (web switch parity);
                  // a partial resume leaves the row unchecked but keeps the sets.
                  <Pressable
                    accessibilityRole="switch"
                    accessibilityState={{ checked: done }}
                    accessibilityLabel={`${names[exercise.exercise] ?? exercise.exercise_name}: ${
                      done ? "انجام شد" : "انجام نشد"
                    }`}
                    onPress={() => toggleDone(index)}
                    hitSlop={4}
                    style={({ pressed }) => ({
                      minHeight: 40,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 4,
                      paddingHorizontal: 10,
                      borderRadius: theme.radius.md,
                      borderWidth: 1,
                      borderColor: done
                        ? theme.colors.successBorder
                        : theme.colors.border,
                      backgroundColor: done
                        ? theme.colors.successSubtle
                        : theme.colors.surface,
                      opacity: pressed ? 0.8 : 1,
                    })}
                  >
                    {done ? (
                      <CheckCircle2 size={15} color={theme.colors.success} strokeWidth={2.2} />
                    ) : (
                      <Circle size={15} color={theme.colors.textMuted} strokeWidth={2} />
                    )}
                    <AppText
                      variant="overline"
                      weight="bold"
                      style={{ color: done ? theme.colors.success : theme.colors.textSecondary }}
                    >
                      {done ? "انجام شد" : "انجام نشد"}
                    </AppText>
                  </Pressable>
                ) : alreadyLogged ? (
                  <Badge
                    label={
                      progress.state === "done"
                        ? "انجام شد"
                        : progress.state === "partial"
                          ? `${toPersianDigits(progress.completed)}/${toPersianDigits(progress.total)}`
                          : "انجام نشد"
                    }
                    tone={
                      progress.state === "done"
                        ? "success"
                        : progress.state === "partial"
                          ? "warning"
                          : "neutral"
                    }
                  />
                ) : (
                  <Circle size={16} color={theme.colors.borderStrong} strokeWidth={2} />
                )}
              </View>
            </Card>
          );
        })}
      </View>

      <Button
        label={
          queued ? "در صف ارسال" : alreadyLogged ? "تمرین ثبت شده است" : "شروع جلسه"
        }
        icon={alreadyLogged || queued ? undefined : Play}
        size="lg"
        disabled={locked || rows.length === 0}
        onPress={startSession}
      />
    </AppScreen>
  );
}
