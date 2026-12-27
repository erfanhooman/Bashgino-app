import { router } from "expo-router";
import { AlertCircle, CheckCircle2, Clock, Layers } from "lucide-react-native";
import { View } from "react-native";

import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/overlay";
import { Badge } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { useWorkoutDay } from "@/hooks/queries";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import { formatJalaliDate, toPersianDigits, weekdayNameFa } from "@bashgino/domain";
import type { ScheduleOccurrence, TrainingPlanExercise } from "@bashgino/types";

/** «۳ ست × ۱۰–۱۲» / «۳ ست × ۴۵ ثانیه» — the compact prescription label. */
function prescriptionLabel(exercise: TrainingPlanExercise): string {
  const sets = Math.max(1, exercise.target_sets || 1);
  if (exercise.target_duration_seconds) {
    return `${toPersianDigits(sets)} ست × ${toPersianDigits(exercise.target_duration_seconds)} ثانیه`;
  }
  const reps = (exercise.target_reps || "").replace("-", "–");
  return reps ? `${toPersianDigits(sets)} ست × ${toPersianDigits(reps)}` : `${toPersianDigits(sets)} ست`;
}

/**
 * Session preview bottom sheet — the Android mirror of the web
 * `WorkoutSessionPreviewSheet`.
 *
 * Metrics come from the schedule occurrence, names from the catalogue join and
 * the exercise rows from the day endpoint — nothing is invented client-side.
 */
export function WorkoutSessionPreviewSheet({
  occurrence,
  planName,
  onClose,
}: {
  occurrence: ScheduleOccurrence | null;
  planName: string;
  onClose: () => void;
}) {
  const theme = useTheme();
  const orgId = useOrgId();
  const query = useWorkoutDay(orgId, occurrence?.day.id, occurrence?.date ?? undefined);
  const exercises = query.data?.day.exercises ?? [];
  const catalogue = useExerciseCatalogueSlice(exercises.map((exercise) => exercise.exercise));

  if (!occurrence) {
    return null;
  }

  const completed = occurrence.status === "COMPLETED";
  const inProgress = occurrence.status === "IN_PROGRESS";
  const dateLabel = occurrence.date
    ? `${occurrence.weekday !== null && occurrence.weekday !== undefined ? `${weekdayNameFa(occurrence.weekday)}، ` : ""}${formatJalaliDate(occurrence.date, { format: "medium" })}`
    : "بدون تاریخ مشخص — هر وقت آماده‌ای";
  const dayHref = `/workout/${occurrence.day.id}${occurrence.date ? `?date=${occurrence.date}` : ""}`;
  const sessionHref = `/session/${occurrence.day.id}${occurrence.date ? `?date=${occurrence.date}` : ""}`;
  const estimate = occurrence.day.estimated_duration_minutes;
  const names = catalogue.data?.names ?? {};

  return (
    <Sheet
      visible
      onClose={onClose}
      title={occurrence.day.name}
      description={dateLabel}
      footer={
        completed ? (
          <View style={{ flexDirection: "row", gap: 8, width: "100%" }}>
            <Button
              label="مشاهده جلسه"
              variant="secondary"
              style={{ flex: 1 }}
              onPress={() => {
                onClose();
                router.push(dayHref as never);
              }}
            />
            <Button
              label="انجام مجدد"
              style={{ flex: 1 }}
              onPress={() => {
                onClose();
                router.push(sessionHref as never);
              }}
            />
          </View>
        ) : (
          <Button
            label={inProgress ? "ادامه تمرین" : "ورود به صفحه کامل جلسه"}
            size="lg"
            fullWidth
            onPress={() => {
              onClose();
              router.push((inProgress ? sessionHref : dayHref) as never);
            }}
          />
        )
      }
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
        <Badge
          label={completed ? "ثبت‌شده" : inProgress ? "در جریان" : "برنامه‌ریزی‌شده"}
          tone={completed ? "success" : inProgress ? "warning" : "neutral"}
          icon={
            completed ? (
              <CheckCircle2 size={12} color={theme.colors.success} strokeWidth={2.4} />
            ) : undefined
          }
        />
        {planName ? (
          <AppText variant="caption" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>
            {planName}
          </AppText>
        ) : null}
      </View>

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          flexWrap: "wrap",
          gap: 8,
          backgroundColor: theme.colors.surfaceSubtle,
          borderRadius: theme.radius.md,
          borderWidth: 1,
          borderColor: theme.colors.border,
          paddingHorizontal: 12,
          paddingVertical: 10,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <Layers size={14} color={theme.colors.brandInk} strokeWidth={2} />
          <AppText variant="caption" weight="bold" tone="secondary">
            {toPersianDigits(occurrence.day.exercise_count)} حرکت
          </AppText>
        </View>
        <AppText variant="caption" tone="muted">•</AppText>
        <AppText variant="caption" weight="bold" tone="secondary">
          {toPersianDigits(occurrence.day.set_count)} ست
        </AppText>
        {estimate ? (
          <>
            <AppText variant="caption" tone="muted">•</AppText>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
              <Clock size={14} color={theme.colors.brandInk} strokeWidth={2} />
              <AppText variant="caption" weight="bold" tone="secondary">
                ~{toPersianDigits(estimate)} دقیقه
              </AppText>
            </View>
          </>
        ) : null}
      </View>

      {query.isLoading ? (
        <AppText variant="caption" tone="muted" center>
          در حال دریافت حرکات جلسه…
        </AppText>
      ) : query.isError ? (
        <View
          style={{
            gap: 6,
            borderRadius: theme.radius.md,
            borderWidth: 1,
            borderColor: theme.colors.errorBorder,
            backgroundColor: theme.colors.errorSubtle,
            padding: theme.spacing.md,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <AlertCircle size={16} color={theme.colors.error} strokeWidth={2} />
            <AppText variant="caption" weight="semibold" tone="error">
              دریافت حرکات جلسه ناموفق بود.
            </AppText>
          </View>
          <Button label="تلاش مجدد" size="sm" variant="secondary" onPress={() => void query.refetch()} />
        </View>
      ) : exercises.length === 0 ? (
        <AppText variant="caption" tone="muted" center>
          این جلسه هنوز حرکتی ندارد.
        </AppText>
      ) : (
        <View style={{ gap: theme.spacing.sm }}>
          {exercises.map((exercise, index) => (
            <View
              key={`${exercise.exercise}-${index}`}
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                borderRadius: theme.radius.md,
                borderWidth: 1,
                borderColor: theme.colors.border,
                backgroundColor: theme.colors.surface,
                paddingHorizontal: 10,
                paddingVertical: 10,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
                <View
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: theme.radius.sm,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: theme.colors.primarySubtle,
                  }}
                >
                  <AppText variant="overline" weight="extrabold" tone="brand">
                    {toPersianDigits(index + 1)}
                  </AppText>
                </View>
                <AppText variant="caption" weight="bold" numberOfLines={1} style={{ flex: 1 }}>
                  {names[exercise.exercise] ?? exercise.exercise_name ?? "حرکت ورزشی"}
                </AppText>
              </View>
              <AppText variant="overline" weight="semibold" tone="secondary">
                {prescriptionLabel(exercise)}
              </AppText>
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}
