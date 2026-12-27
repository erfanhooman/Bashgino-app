import { useMutation, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { CalendarRange, Dumbbell } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, EmptyState, MetaChip } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import ActivePlanConflictSheet, {
  conflictListFromError,
  type ActivePlanConflict,
} from "@/features/training/ActivePlanConflictSheet";
import * as api from "@/services/api/endpoints";
import { qk, queryClient } from "@/services/query";
import { useTheme } from "@/theme";
import { goalLabel, toPersianDigits } from "@bashgino/domain";
import type { PlanTemplate } from "@bashgino/types";

/**
 * «اختصاص برنامه جدید» — pick a reusable plan from the library and give this
 * trainee an independent copy. One ACTIVE plan per trainee: a 409
 * ACTIVE_PLAN_EXISTS opens the shared ActivePlanConflictSheet and only resends
 * with `confirm_supersede` after confirmation (the old active copy becomes
 * SUPERSEDED).
 */
export default function AssignPlanSheet({
  visible,
  orgId,
  clientId,
  onClose,
  onAssigned,
}: {
  visible: boolean;
  orgId: string | null;
  clientId: string;
  onClose: () => void;
  onAssigned?: () => void;
}) {
  const theme = useTheme();
  const { show } = useSnackbar();
  const [conflicts, setConflicts] = useState<ActivePlanConflict[]>([]);
  const [pendingTemplate, setPendingTemplate] = useState<PlanTemplate | null>(null);

  const templates = useQuery<PlanTemplate[]>({
    queryKey: qk.planTemplates(orgId),
    queryFn: () => api.getPlanTemplates(orgId as string),
    enabled: visible && Boolean(orgId),
  });

  const assign = useMutation({
    mutationFn: (variables: { template: PlanTemplate; confirmSupersede?: boolean }) =>
      api.instantiateTemplate(
        orgId as string,
        variables.template.id,
        clientId,
        undefined,
        variables.confirmSupersede,
      ),
    onSuccess: (_plan, variables) => {
      void queryClient.invalidateQueries({ queryKey: qk.trainingPlans(orgId) });
      void queryClient.invalidateQueries({ queryKey: qk.client(orgId, clientId) });
      void queryClient.invalidateQueries({ queryKey: qk.clients(orgId) });
      setConflicts([]);
      setPendingTemplate(null);
      show(`«${variables.template.name}» به ورزشکار اختصاص یافت.`, "success");
      onAssigned?.();
      onClose();
    },
    onError: (error, variables) => {
      const list = conflictListFromError(error);
      if ((error as { code?: string })?.code === "ACTIVE_PLAN_EXISTS" && list.length > 0) {
        setPendingTemplate(variables.template);
        setConflicts(list);
        return;
      }
      show(error instanceof Error ? error.message : "اختصاص برنامه انجام نشد.", "error");
    },
  });

  const list = templates.data ?? [];

  return (
    <>
      <Sheet
        visible={visible}
        onClose={onClose}
        title="اختصاص برنامه جدید"
        description="یک برنامه از کتابخانه انتخاب کنید تا برای این شاگرد کپی مستقل ساخته شود."
      >
        {templates.isLoading ? (
          <SkeletonCard rows={3} />
        ) : templates.isError ? (
          <ErrorState message="کتابخانه برنامه‌ها بارگذاری نشد." onRetry={() => void templates.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            title="کتابخانه برنامه‌ها خالی است"
            description="ابتدا از بخش تمرین‌ها یک برنامه قابل‌استفاده بسازید."
            icon={<Dumbbell size={24} color={theme.colors.brandInk} strokeWidth={1.8} />}
          />
        ) : (
          <View style={{ gap: theme.spacing.sm }}>
            {list.map((template) => (
              <Card
                key={template.id}
                padded={false}
                onPress={() => assign.mutate({ template })}
                style={{ padding: theme.spacing.md, gap: 6 }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="body" weight="semibold" numberOfLines={1}>
                      {template.name}
                    </AppText>
                    <AppText variant="caption" tone="muted" numberOfLines={1}>
                      {goalLabel(template.goal) || "هدف عمومی"}
                    </AppText>
                  </View>
                  {template.is_ready ? (
                    <Badge label="آماده تخصیص" tone="success" />
                  ) : (
                    <Badge label="ناتمام" tone="warning" />
                  )}
                </View>
                <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                  <MetaChip label={`${toPersianDigits(template.day_count)} روز`} />
                  <MetaChip label={`${toPersianDigits(template.exercise_count)} حرکت`} />
                  {template.assigned_count > 0 ? (
                    <MetaChip label={`${toPersianDigits(template.assigned_count)} شاگرد`} />
                  ) : null}
                </View>
              </Card>
            ))}
          </View>
        )}
        <Button
          label="مشاهده کتابخانه کامل"
          variant="outline"
          icon={CalendarRange}
          onPress={() => {
            onClose();
            router.push("/training" as never);
          }}
          fullWidth
          style={{ marginTop: theme.spacing.sm }}
        />
      </Sheet>

      <ActivePlanConflictSheet
        visible={conflicts.length > 0}
        conflicts={conflicts}
        busy={assign.isPending}
        onConfirm={() => {
          if (pendingTemplate) assign.mutate({ template: pendingTemplate, confirmSupersede: true });
        }}
        onClose={() => {
          setConflicts([]);
          setPendingTemplate(null);
        }}
      />
    </>
  );
}
