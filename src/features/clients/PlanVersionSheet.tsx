import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2, History, Pencil, RotateCcw } from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { Button } from "@/components/ui/button";
import { Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, MetaChip } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import ActivePlanConflictSheet, {
  conflictListFromError,
  type ActivePlanConflict,
} from "@/features/training/ActivePlanConflictSheet";
import * as api from "@/services/api/endpoints";
import type { PlanRevisionRecord } from "@/services/api/endpoints";
import { qk, queryClient } from "@/services/query";
import { useTheme } from "@/theme";
import { formatJalaliDate, toPersianDigits } from "@bashgino/domain";
import type { TrainingPlan } from "@bashgino/types";

/**
 * «نسخه» — the sheet behind the history icon on a prescribed training plan.
 *
 * A trainee's plans are independent copies (each assignment is one plan with
 * its own `revision_number`). This sheet shows one version in detail (days +
 * exercises), lists the earlier versions snapshotted before each content
 * change (`GET training-plans/{id}/revisions/`) so the coach can open one and
 * restore it — and when the shown version is not the active one, lets the
 * coach make it the trainee's active plan (the server supersedes the previous
 * ACTIVE copy in a single transaction — history is never deleted).
 */

interface SheetExercise {
  id?: string;
  exercise_name?: string;
  exercise_name_fa?: string | null;
  target_sets?: number;
  target_reps?: string;
  target_reps_list?: number[] | null;
  target_reps_per_set?: number[] | null;
  target_duration_seconds?: number | null;
  target_duration_list?: number[] | null;
  target_duration_per_set?: number[] | null;
}

interface SheetDay {
  id?: string;
  day_number?: number;
  name?: string;
  exercises?: SheetExercise[];
}

function targetLine(exercise: SheetExercise): string {
  if (exercise.target_duration_seconds !== null && exercise.target_duration_seconds !== undefined) {
    const list = (exercise.target_duration_per_set || exercise.target_duration_list || []).filter(
      (value) => Number.isFinite(value),
    );
    const seconds = list.length
      ? list.map((value) => toPersianDigits(value)).join(" · ")
      : toPersianDigits(exercise.target_duration_seconds ?? 0);
    return `${seconds} ثانیه`;
  }
  const perSet = (exercise.target_reps_per_set || exercise.target_reps_list || []).filter((value) =>
    Number.isFinite(value),
  );
  const reps = perSet.length
    ? perSet.map((value) => toPersianDigits(value)).join(" · ")
    : toPersianDigits(exercise.target_reps || "—");
  return `${reps} تکرار`;
}

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "فعال",
  DRAFT: "پیش‌نویس",
  SUPERSEDED: "جایگزین‌شده",
  ARCHIVED: "بایگانی",
};

export default function PlanVersionSheet({
  visible,
  plan,
  orgId,
  onClose,
  onActivate,
  onEdit,
  activating = false,
  onRestored,
}: {
  visible: boolean;
  plan: TrainingPlan | null;
  orgId: string | null;
  onClose: () => void;
  onActivate: () => void;
  onEdit?: () => void;
  activating?: boolean;
  onRestored?: () => void;
}) {
  const theme = useTheme();
  const { show } = useSnackbar();
  const [conflicts, setConflicts] = useState<ActivePlanConflict[]>([]);
  const [pendingRevision, setPendingRevision] = useState<number | null>(null);

  const planId = plan?.id ?? null;

  // The chosen version resets whenever the sheet closes or the plan changes;
  // deriving it from the key avoids a setState-in-effect (and the flash it
  // would cause) — a stale key simply reads as "current".
  const viewKey = `${planId ?? ""}:${visible ? "open" : "closed"}`;
  const [viewingState, setViewingState] = useState<{ key: string; viewing: number | "current" }>({
    key: viewKey,
    viewing: "current",
  });
  const viewing = viewingState.key === viewKey ? viewingState.viewing : "current";
  const setViewing = (value: number | "current") =>
    setViewingState({ key: viewKey, viewing: value });

  const revisionsQuery = useQuery({
    queryKey: ["plan-revisions", orgId, planId],
    queryFn: () => api.getTrainingPlanRevisions(orgId as string, planId as string),
    enabled: visible && Boolean(orgId && planId),
  });

  const restore = useMutation({
    mutationFn: (variables: { revision: number; confirm?: boolean }) =>
      api.restoreTrainingPlanRevision(
        orgId as string,
        planId as string,
        variables.revision,
        {
          activate: true,
          ...(variables.confirm ? { confirm_supersede: true } : {}),
        },
      ),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: qk.trainingPlans(orgId) });
      void queryClient.invalidateQueries({ queryKey: ["client", orgId] });
      void queryClient.invalidateQueries({ queryKey: qk.clients(orgId) });
      void queryClient.invalidateQueries({ queryKey: ["plan-revisions", orgId, planId] });
      setConflicts([]);
      setPendingRevision(null);
      show(`نسخه ${toPersianDigits(variables.revision)} بازگردانی و فعال شد.`, "success");
      onRestored?.();
      onClose();
    },
    onError: (error, variables) => {
      const list = conflictListFromError(error);
      if ((error as { code?: string })?.code === "ACTIVE_PLAN_EXISTS" && list.length > 0) {
        setPendingRevision(variables.revision);
        setConflicts(list);
        return;
      }
      show(error instanceof Error ? error.message : "بازگردانی نسخه انجام نشد.", "error");
    },
  });

  if (!plan) return null;

  const revisions: PlanRevisionRecord[] = revisionsQuery.data?.revisions ?? [];
  const viewingRevision =
    viewing === "current" ? null : revisions.find((rev) => rev.revision_number === viewing) || null;

  const isActive = plan.status === "ACTIVE";
  const days: SheetDay[] = viewingRevision
    ? ((viewingRevision.snapshot?.days as unknown as SheetDay[]) ?? [])
    : ((plan.days as unknown as SheetDay[]) ?? []);
  const exerciseTotal = days.reduce((total, day) => total + (day.exercises?.length || 0), 0);
  const viewedRevision = viewingRevision ? viewingRevision.revision_number : plan.revision_number ?? 1;
  const viewedStartDate = viewingRevision ? viewingRevision.snapshot?.start_date : plan.start_date;
  const restoring = restore.isPending;

  const footer = viewingRevision ? (
    <View style={{ gap: 8 }}>
      <Button
        label={restoring ? "در حال بازگردانی…" : "بازگرداندن و فعال‌سازی این نسخه"}
        icon={RotateCcw}
        loading={restoring}
        onPress={() => restore.mutate({ revision: viewedRevision })}
        fullWidth
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button
          label="بازگشت به نسخه فعلی"
          variant="secondary"
          size="sm"
          style={{ flex: 1 }}
          onPress={() => setViewing("current")}
        />
        <Button label="بستن" variant="secondary" size="sm" style={{ flex: 1 }} onPress={onClose} />
      </View>
    </View>
  ) : (
    <View style={{ gap: 8 }}>
      {isActive ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "center",
            gap: 6,
            borderRadius: theme.radius.md,
            borderWidth: 1,
            borderColor: theme.colors.successBorder,
            backgroundColor: theme.colors.successSubtle,
            paddingVertical: 10,
          }}
        >
          <CheckCircle2 size={16} color={theme.colors.success} strokeWidth={2} />
          <AppText variant="caption" weight="semibold" tone="success">
            این نسخه همین حالا برنامه فعال است
          </AppText>
        </View>
      ) : (
        <Button
          label={activating ? "در حال فعال‌سازی…" : "انتخاب به‌عنوان برنامه فعال"}
          icon={CheckCircle2}
          loading={activating}
          onPress={onActivate}
          fullWidth
        />
      )}
      <View style={{ flexDirection: "row", gap: 8 }}>
        {onEdit ? (
          <Button
            label="ویرایش این نسخه"
            variant="secondary"
            icon={Pencil}
            size="sm"
            style={{ flex: 1 }}
            onPress={onEdit}
          />
        ) : null}
        <Button label="بستن" variant="secondary" size="sm" style={{ flex: 1 }} onPress={onClose} />
      </View>
    </View>
  );

  return (
    <>
      <Sheet
        visible={visible}
        onClose={onClose}
        title={plan.name}
        description={`جزئیات نسخه و روزهای تمرینی این شاگرد`}
        footer={footer}
      >
        <View style={{ gap: theme.spacing.sm }}>
          {(revisions.length > 0 || revisionsQuery.isLoading) && (
            <View style={{ gap: 6 }}>
              <AppText variant="caption" weight="semibold" tone="secondary">
                نسخه‌های این برنامه
              </AppText>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                <Pressable
                  onPress={() => setViewing("current")}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 6,
                    borderRadius: theme.radius.md,
                    borderWidth: 1,
                    borderColor: viewing === "current" ? theme.colors.primary : theme.colors.border,
                    backgroundColor:
                      viewing === "current" ? theme.colors.primarySubtle : theme.colors.surface,
                  }}
                >
                  <AppText variant="caption" weight="semibold" tone={viewing === "current" ? "brand" : "secondary"}>
                    نسخه {toPersianDigits(plan.revision_number ?? 1)} (فعلی)
                  </AppText>
                </Pressable>
                {revisions.map((revision) => {
                  const selected = viewing === revision.revision_number;
                  return (
                    <Pressable
                      key={revision.id}
                      onPress={() => setViewing(revision.revision_number)}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 6,
                        borderRadius: theme.radius.md,
                        borderWidth: 1,
                        borderColor: selected ? theme.colors.primary : theme.colors.border,
                        backgroundColor: selected ? theme.colors.primarySubtle : theme.colors.surface,
                      }}
                    >
                      <AppText variant="caption" weight="semibold" tone={selected ? "brand" : "secondary"}>
                        نسخه {toPersianDigits(revision.revision_number)}
                      </AppText>
                    </Pressable>
                  );
                })}
              </View>
              {revisionsQuery.isLoading ? (
                <AppText variant="caption" tone="muted">
                  در حال بارگذاری نسخه‌ها…
                </AppText>
              ) : null}
            </View>
          )}

          {viewingRevision ? (
            <AppText variant="caption" tone="muted">
              محتوای نسخه {toPersianDigits(viewedRevision)}
              {viewingRevision.created_at
                ? ` (ذخیره‌شده ${formatJalaliDate(viewingRevision.created_at, { format: "medium" })}${
                    viewingRevision.created_by_name ? ` توسط ${viewingRevision.created_by_name}` : ""
                  })`
                : ""}
              . با «بازگرداندن و فعال‌سازی این نسخه» همین روزها و حرکات روی برنامه شاگرد اعمال و فعال
              می‌شود.
            </AppText>
          ) : null}

          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            {!viewingRevision ? (
              <>
                <Badge
                  label={`نسخه ${toPersianDigits(plan.revision_number ?? 1)}`}
                  tone="primary"
                  icon={<History size={12} color={theme.colors.brandInk} strokeWidth={2} />}
                />
                <Badge
                  label={STATUS_LABEL[plan.status] ?? plan.status}
                  tone={isActive ? "success" : plan.status === "SUPERSEDED" ? "neutral" : "warning"}
                />
              </>
            ) : (
              <Badge label={`پیش‌نمایش نسخه ${toPersianDigits(viewedRevision)}`} tone="primary" />
            )}
            <MetaChip label={`${toPersianDigits(days.length)} روز`} />
            <MetaChip label={`${toPersianDigits(exerciseTotal)} حرکت`} />
            {viewedStartDate ? (
              <MetaChip label={`شروع ${formatJalaliDate(viewedStartDate, { format: "medium" })}`} />
            ) : null}
          </View>

          {days.length === 0 ? (
            <AppText variant="caption" tone="muted">
              این نسخه هنوز روز تمرینی ندارد.
            </AppText>
          ) : (
            days.map((day, dayIndex) => (
              <Card
                key={day.id ?? `${day.day_number ?? dayIndex}-${dayIndex}`}
                variant="subtle"
                style={{ gap: 6 }}
              >
                <AppText variant="body" weight="semibold">
                  {day.name || `روز ${toPersianDigits(day.day_number ?? dayIndex + 1)}`}
                </AppText>
                {(day.exercises || []).map((exercise, exerciseIndex) => (
                  <View
                    key={exercise.id ?? `${exercise.exercise_name ?? "ex"}-${exerciseIndex}`}
                    style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}
                  >
                    <AppText variant="caption" weight="medium" style={{ flex: 1 }} numberOfLines={1}>
                      {toPersianDigits(exerciseIndex + 1)}.{" "}
                      {exercise.exercise_name_fa || exercise.exercise_name || "حرکت"}
                    </AppText>
                    <AppText variant="caption" tone="secondary" numeric>
                      {toPersianDigits(exercise.target_sets ?? 1)} ست × {targetLine(exercise)}
                    </AppText>
                  </View>
                ))}
              </Card>
            ))
          )}
        </View>
      </Sheet>

      <ActivePlanConflictSheet
        visible={conflicts.length > 0}
        conflicts={conflicts}
        busy={restoring}
        onConfirm={() => {
          if (pendingRevision !== null) restore.mutate({ revision: pendingRevision, confirm: true });
        }}
        onClose={() => {
          setConflicts([]);
          setPendingRevision(null);
        }}
      />
    </>
  );
}
