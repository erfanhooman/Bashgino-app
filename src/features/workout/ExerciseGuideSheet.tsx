/**
 * Mid-workout exercise guide sheet (card #48) shared by the day overview and
 * the guided player. Fetches the exercise's dataset detail on demand; the
 * prescription/coach notes are already on the flow exercise, so the sheet still
 * works offline (without the muscle heatmap).
 */
import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { View } from "react-native";

import { Button } from "@/components/ui/button";
import { LoadingBlock } from "@/components/ui/layout";
import { Sheet } from "@/components/ui/overlay";
import { Badge, Card, MetaChip } from "@/components/ui/surface";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { buildMuscleHeatmapNames, MuscleHeatmap } from "@/components/workout/MuscleHeatmap";
import { ApiError } from "@/services/api/client";
import { normalizeExerciseDetail } from "@/services/api/exerciseDetail";
import { getExerciseDetail } from "@/services/api/endpoints";
import { OFFLINE_BADGE } from "@/services/offline/copy";
import { useTheme } from "@/theme";
import {
  formatRest,
  toPersianDigits,
  type FlowExercise,
} from "@bashgino/domain";
import { useMemo } from "react";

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

function muscleLabel(muscle: { localized_name_fa?: string | null; canonical_name: string }): string {
  return muscle.localized_name_fa || muscle.canonical_name;
}

export function ExerciseGuideSheet({
  visible,
  onClose,
  exercise,
  usingPack,
  online,
}: {
  visible: boolean;
  onClose: () => void;
  exercise: FlowExercise | null;
  usingPack: boolean;
  online: boolean;
}) {
  const theme = useTheme();
  const guideExerciseId = visible ? exercise?.exerciseId ?? null : null;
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
  const guideOffline =
    usingPack &&
    (!online || (guideDetail.error instanceof ApiError && guideDetail.error.status === 0));
  const guideImage = exercise?.frames?.[0] ?? guide?.mediaUrls[0] ?? null;
  const guideHasMuscleIds = Boolean(
    guide && (guide.primaryIds.length > 0 || guide.secondaryIds.length > 0),
  );
  const guideMuscleNames = useMemo(
    () => buildMuscleHeatmapNames(guide?.primaryMuscles, guide?.secondaryMuscles),
    [guide],
  );

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={exercise?.name ?? "راهنمای حرکت"}
      description={exercise?.canonicalName || undefined}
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
          {exercise?.targetSets ? (
            <MetaChip label={`${toPersianDigits(exercise.targetSets)} ست`} />
          ) : null}
          {exercise?.reps ? <MetaChip label={repsTargetLabel(exercise)} /> : null}
          {exercise?.restSeconds ? (
            <MetaChip label={`استراحت ${formatRest(exercise.restSeconds)}`} />
          ) : null}
        </View>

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

        {visible && guide && guideHasMuscleIds && !guideOffline ? (
          <MuscleHeatmap
            primaryIds={guide.primaryIds}
            secondaryIds={guide.secondaryIds}
            primaryNames={guideMuscleNames.primaryNames}
            secondaryNames={guideMuscleNames.secondaryNames}
          />
        ) : null}

        {guideOffline ? (
          <View
            style={{ width: "100%", flexDirection: "row", alignItems: "center", gap: 6 }}
          >
            <Badge label={OFFLINE_BADGE} tone="warning" />
            <AppText variant="caption" tone="muted" style={{ flex: 1 }}>
              جزئیات عضلانی در حالت آفلاین در دسترس نیست؛ تمرین را ادامه دهید.
            </AppText>
          </View>
        ) : null}

        {exercise?.instructions ? (
          <Card style={{ width: "100%", gap: 6 }}>
            <AppText variant="caption" weight="bold" tone="brand">
              توصیه‌های مربی:
            </AppText>
            <AppText variant="caption" tone="secondary">
              {exercise.instructions}
            </AppText>
          </Card>
        ) : null}
        <Button label="متوجه شدم" fullWidth onPress={onClose} />
      </View>
    </Sheet>
  );
}
