import { useMutation, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  ChevronLeft,
  Dumbbell,
  History,
  MessageSquare,
  Phone,
  Plus,
  Ruler,
  TrendingUp,
  UserCog,
  Utensils,
} from "lucide-react-native";
import { useState } from "react";
import { Pressable, View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ErrorState, SkeletonCard, StatTile } from "@/components/ui/layout";
import { Dialog, Sheet, useSnackbar } from "@/components/ui/overlay";
import { Avatar, Badge, Card, Divider, EmptyState, MetaChip, SectionHeader } from "@/components/ui/surface";
import { SegmentedTabs, UnderlineTabs } from "@/components/ui/tabs";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { ActivityBadge, lastWorkoutLine } from "@/features/clients/activity";
import AssignPlanSheet from "@/features/clients/AssignPlanSheet";
import PlanVersionSheet from "@/features/clients/PlanVersionSheet";
import { SessionTimeline } from "@/features/clients/SessionTimeline";
import { useClientDetail, useOrgCoaches, useTrainingPlans } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { invalidateCoachActivity, qk, queryClient } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import { formatJalaliDate, goalLabel, toPersianDigits } from "@bashgino/domain";
import type {
  BodyMeasurement,
  NutritionLog,
  NutritionPlan,
  PlanAdherence,
  ProgressPhoto,
  TrainingPlan,
  WorkoutSessionSummary,
} from "@bashgino/types";

const STATUS_LABEL: Record<string, string> = {
  ACTIVE: "فعال",
  INVITED: "در انتظار ثبت‌نام",
  ONBOARDING_PENDING: "در انتظار تکمیل",
  ARCHIVED: "بایگانی",
};

type DossierTab = "training" | "nutrition" | "progress" | "notes";
type SubView = "plans" | "logs";

/**
 * Athlete file.
 *
 * Full parity dossier with Web:
 * 1. Training: Assigned Plans + Workout Session History logs
 * 2. Nutrition: Assigned Nutrition Plans + Daily Nutrition Logs
 * 3. Progress: Body measurements + Progress photos with coach feedback
 * 4. Notes: Coach private notes
 * 5. Actions: Change Coach + Archive / Unarchive
 */
export default function ClientDetailScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const { show } = useSnackbar();
  const params = useLocalSearchParams<{ id: string }>();
  const clientId = params.id;

  const query = useClientDetail(orgId, clientId);
  const coaches = useOrgCoaches(orgId);

  // Training Plans
  const plans = useTrainingPlans(orgId);
  const clientPlans = (plans.data ?? []).filter(
    (plan) => plan.client_profile === clientId && plan.status !== "ARCHIVED",
  );

  // Workout Session Logs — the coach's timeline for this trainee. Same 30s
  // activity memory as the roster/dossier; the pull-to-refresh handles urgency.
  const workoutSessions = useQuery<WorkoutSessionSummary[]>({
    queryKey: qk.clientSessions(orgId, clientId ?? ""),
    queryFn: () => api.getWorkoutSessions(orgId as string, { clientId }),
    enabled: Boolean(orgId && clientId),
    staleTime: 30_000,
  });

  // Nutrition Plans
  const nutritionPlans = useQuery<NutritionPlan[]>({
    queryKey: ["client-nutrition-plans", orgId, clientId],
    queryFn: () => api.getNutritionPlans(orgId as string),
    select: (list) => list.filter((p) => (p as any).client_profile === clientId || (p as any).assigned_client === clientId),
    enabled: Boolean(orgId && clientId),
  });

  // Nutrition Logs
  const nutritionLogs = useQuery<NutritionLog[]>({
    queryKey: ["client-nutrition-logs", orgId, clientId],
    queryFn: () => api.getNutritionLogs(orgId as string, clientId),
    enabled: Boolean(orgId && clientId),
  });

  // Measurements
  const measurements = useQuery<BodyMeasurement[]>({
    queryKey: ["client-measurements", orgId, clientId],
    queryFn: () => api.getMeasurements(orgId as string, clientId),
    enabled: Boolean(orgId && clientId),
  });

  // Progress Photos
  const progressPhotos = useQuery<ProgressPhoto[]>({
    queryKey: ["client-progress-photos", orgId, clientId],
    queryFn: () => api.getProgressPhotos(orgId as string, clientId),
    enabled: Boolean(orgId && clientId),
  });

  // 30-day schedule adherence for this trainee's active plan (dated plans only).
  const adherence = useQuery<PlanAdherence>({
    queryKey: ["client-adherence", orgId, clientId],
    queryFn: () => api.getPlanAdherence(orgId as string, { days: 30, clientId }),
    enabled: Boolean(orgId && clientId),
    staleTime: 60_000,
  });

  // Navigation and dialog states
  const [activeTab, setActiveTab] = useState<DossierTab>("training");
  const [trainingSubView, setTrainingSubView] = useState<SubView>("plans");
  const [nutritionSubView, setNutritionSubView] = useState<SubView>("plans");

  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);
  const [assignPlanOpen, setAssignPlanOpen] = useState(false);
  const [versionPlan, setVersionPlan] = useState<TrainingPlan | null>(null);
  const [pendingActivate, setPendingActivate] = useState<TrainingPlan | null>(null);

  // Feedback modal state
  const [feedbackPhoto, setFeedbackPhoto] = useState<ProgressPhoto | null>(null);
  const [feedbackText, setFeedbackText] = useState("");

  const savedNotes = query.data?.notes ?? "";
  const notes = notesDraft ?? savedNotes;
  const dirty = notesDraft !== null && notesDraft !== savedNotes;

  const saveNotes = useMutation({
    mutationFn: () => api.updateClient(orgId as string, clientId, { notes }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.client(orgId, clientId) });
      setNotesDraft(null);
      show("یادداشت ذخیره شد.", "success");
    },
    onError: (error) => show(error instanceof Error ? error.message : "ذخیره نشد.", "error"),
  });

  const assign = useMutation({
    mutationFn: (membershipId: string) =>
      api.assignCoach(orgId as string, clientId, membershipId, true),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.client(orgId, clientId) });
      void queryClient.invalidateQueries({ queryKey: qk.clients(orgId) });
      setAssignOpen(false);
      show("مربی مسئول تعیین شد.", "success");
    },
    onError: (error) => show(error instanceof Error ? error.message : "تخصیص انجام نشد.", "error"),
  });

  const activatePlan = useMutation({
    mutationFn: (variables: { plan: TrainingPlan; confirm?: boolean }) =>
      api.updateTrainingPlan(orgId as string, variables.plan.id, {
        status: "ACTIVE",
        ...(variables.confirm ? { confirm_supersede: true } : {}),
      }),
    onSuccess: (_data, variables) => {
      void queryClient.invalidateQueries({ queryKey: qk.trainingPlans(orgId) });
      void queryClient.invalidateQueries({ queryKey: qk.client(orgId, clientId) });
      void queryClient.invalidateQueries({ queryKey: qk.clients(orgId) });
      void queryClient.invalidateQueries({ queryKey: ["client-adherence", orgId, clientId] });
      setPendingActivate(null);
      setVersionPlan(null);
      show(`«${variables.plan.name}» به‌عنوان برنامه فعال تنظیم شد.`, "success");
    },
    onError: (error, variables) => {
      if ((error as { code?: string })?.code === "ACTIVE_PLAN_EXISTS") {
        setPendingActivate(variables.plan);
        return;
      }
      show(error instanceof Error ? error.message : "فعال‌سازی برنامه انجام نشد.", "error");
    },
  });

  // Nutrition activation mirrors the training rule: activating one copy
  // deactivates the others for this trainee (server-side, same request).
  const activateNutrition = useMutation({
    mutationFn: (plan: NutritionPlan) =>
      api.updateNutritionPlan(orgId as string, plan.id, { is_active: true }),
    onSuccess: () => {
      void queryClient.invalidateQueries({
        queryKey: ["client-nutrition-plans", orgId, clientId],
      });
      show("رژیم به‌عنوان برنامه فعال تنظیم شد.", "success");
    },
    onError: (error) =>
      show(error instanceof Error ? error.message : "فعال‌سازی رژیم انجام نشد.", "error"),
  });

  const toggleArchive = useMutation({
    mutationFn: () => {
      const isCurrentlyArchived = query.data?.status === "ARCHIVED";
      if (isCurrentlyArchived) {
        return api.updateClient(orgId as string, clientId, { status: "ACTIVE" });
      }
      return api.archiveClient(orgId as string, clientId);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: qk.client(orgId, clientId) });
      void queryClient.invalidateQueries({ queryKey: qk.clients(orgId) });
      setArchiveConfirmOpen(false);
      show("وضعیت پرونده به‌روزرسانی شد.", "success");
    },
    onError: (error) => show(error instanceof Error ? error.message : "عملیات انجام نشد.", "error"),
  });

  const submitFeedback = useMutation({
    mutationFn: () => {
      if (!feedbackPhoto) return Promise.resolve();
      return api.submitPhotoFeedback(orgId as string, feedbackPhoto.id, {
        coach_feedback: feedbackText.trim(),
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["client-progress-photos", orgId, clientId] });
      setFeedbackPhoto(null);
      setFeedbackText("");
      show("بازخورد شما برای تصویر ثبت شد.", "success");
    },
    onError: (error) => show(error instanceof Error ? error.message : "ثبت بازخورد انجام نشد.", "error"),
  });

  if (query.isLoading) {
    return (
      <AppScreen showHeader={false}>
        <SkeletonCard rows={4} />
      </AppScreen>
    );
  }

  if (query.isError || !query.data) {
    return (
      <AppScreen showHeader={false}>
        <ErrorState message="پرونده ورزشکار بارگذاری نشد." onRetry={() => void query.refetch()} />
        <Button label="بازگشت" variant="secondary" onPress={() => router.back()} />
      </AppScreen>
    );
  }

  const client = query.data;
  const trainee = client.user;
  const isArchived = client.status === "ARCHIVED";
  const latestMeasurement = (measurements.data ?? [])[0] ?? null;
  const bmi =
    client.height_cm && client.weight_kg ? client.weight_kg / ((client.height_cm / 100) ** 2) : null;
  const adherenceData = adherence.data;

  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching || workoutSessions.isRefetching}
      onRefresh={() => {
        // Badge truth lives on the roster and the desk too; invalidating the
        // three coach surfaces keeps them consistent after one pull.
        void invalidateCoachActivity(queryClient, orgId);
        void workoutSessions.refetch();
        void nutritionPlans.refetch();
        void nutritionLogs.refetch();
        void measurements.refetch();
        void progressPhotos.refetch();
      }}
      contentContainerStyle={{ gap: theme.spacing.lg }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Button label="بازگشت" variant="ghost" size="sm" onPress={() => router.back()} />
        <Button
          label={isArchived ? "خروج از بایگانی" : "بایگانی پرونده"}
          variant="outline"
          size="sm"
          icon={Archive}
          onPress={() => setArchiveConfirmOpen(true)}
        />
      </View>

      {/* Athlete Header */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Avatar name={trainee?.full_name ?? "؟"} size={56} />
        <View style={{ flex: 1, gap: 3 }}>
          <AppText variant="title" numberOfLines={1}>
            {trainee?.full_name ?? "بدون نام"}
          </AppText>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <Phone size={13} color={theme.colors.textMuted} strokeWidth={2} />
            <AppText variant="caption" tone="secondary" numeric>
              {ltrIsolate(trainee?.phone_number ?? "—")}
            </AppText>
          </View>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 2 }}>
            <Badge
              label={STATUS_LABEL[client.status] ?? client.status}
              tone={client.status === "ACTIVE" ? "success" : "warning"}
            />
            <ActivityBadge status={client.workout_status} />
            <MetaChip label={`عضویت: ${formatJalaliDate(client.created_at, { format: "medium" })}`} />
          </View>
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {lastWorkoutLine(client.last_workout_completed_at)}
          </AppText>
        </View>
      </View>

      {client.injury_history ? (
        <Card
          style={{
            gap: 6,
            backgroundColor: theme.colors.warningSubtle,
            borderColor: theme.colors.warningBorder,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
            <AlertTriangle size={16} color={theme.colors.warning} strokeWidth={2} />
            <AppText variant="caption" weight="semibold" tone="warning">
              ملاحظه پزشکی
            </AppText>
          </View>
          <AppText variant="caption" tone="secondary">
            {client.injury_history}
          </AppText>
        </Card>
      ) : null}

      {client.age != null || client.height_cm != null || client.weight_kg != null ? (
        <View style={{ gap: theme.spacing.sm }}>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            {client.age != null ? (
              <StatTile label="سن" value={`${toPersianDigits(client.age)} سال`} />
            ) : null}
            {client.height_cm != null ? (
              <StatTile label="قد" value={`${toPersianDigits(client.height_cm)} سانتی‌متر`} />
            ) : null}
          </View>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            {client.weight_kg != null ? (
              <StatTile label="وزن" value={`${toPersianDigits(client.weight_kg)} کیلوگرم`} />
            ) : null}
            {bmi != null ? (
              <StatTile label="شاخص توده بدنی (BMI)" value={toPersianDigits(Number(bmi.toFixed(1)))} />
            ) : null}
          </View>
        </View>
      ) : null}

      {/* Primary Coach Card */}
      <Card style={{ gap: 10 }}>
        <SectionHeader
          title="مربی مسئول"
          icon={<UserCog size={18} color={theme.colors.brandInk} strokeWidth={2} />}
          action={
            <Button label="تغییر" size="sm" variant="outline" onPress={() => setAssignOpen(true)} />
          }
        />
        <Divider />
        {client.primary_coach ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Avatar name={client.primary_coach.full_name} size={34} />
            <View style={{ flex: 1 }}>
              <AppText variant="body" weight="medium">
                {client.primary_coach.full_name}
              </AppText>
              {client.primary_coach.email ? (
                <AppText variant="caption" tone="muted">
                  {client.primary_coach.email}
                </AppText>
              ) : null}
            </View>
          </View>
        ) : (
          <AppText variant="caption" tone="warning">
            این ورزشکار هنوز مربی مسئول ندارد؛ برای شروع برنامه‌ریزی، مربی تعیین کنید.
          </AppText>
        )}
      </Card>

      {adherenceData?.available && adherenceData.percent != null ? (
        <Card style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <AppText variant="caption" weight="semibold">
              پایبندی ۳۰ روز اخیر
            </AppText>
            <AppText variant="caption" weight="semibold" tone="brand" numeric>
              ٪{toPersianDigits(adherenceData.percent)}
            </AppText>
          </View>
          <View
            style={{
              height: 6,
              borderRadius: theme.radius.full,
              backgroundColor: theme.colors.surfaceSubtle,
              overflow: "hidden",
            }}
          >
            <View
              style={{
                width: `${Math.min(100, Math.max(0, Math.round(adherenceData.percent)))}%`,
                height: 6,
                backgroundColor: theme.colors.primary,
              }}
            />
          </View>
          <AppText variant="caption" tone="muted" numeric>
            {toPersianDigits(adherenceData.completed)} از {toPersianDigits(adherenceData.scheduled)} جلسه انجام شد
          </AppText>
        </Card>
      ) : null}

      {/* Dossier Tabs */}
      <SegmentedTabs
        value={activeTab}
        onChange={(val) => setActiveTab(val as DossierTab)}
        options={[
          { key: "training", label: "تمرین", count: clientPlans.length },
          { key: "nutrition", label: "تغذیه", count: (nutritionPlans.data ?? []).length },
          { key: "progress", label: "پیشرفت", count: (progressPhotos.data ?? []).length },
          { key: "notes", label: "یادداشت‌ها" },
        ]}
      />

      {/* ── TAB 1: TRAINING ────────────────────────────────────────── */}
      {activeTab === "training" && (
        <View style={{ gap: theme.spacing.md }}>
          <UnderlineTabs
            value={trainingSubView}
            onChange={(val) => setTrainingSubView(val as SubView)}
            options={[
              { key: "plans", label: "برنامه‌های تمرینی" },
              { key: "logs", label: `تاریخچه تمرین‌ها (${toPersianDigits((workoutSessions.data ?? []).length)})` },
            ]}
          />

          {trainingSubView === "plans" ? (
            <View style={{ gap: theme.spacing.sm }}>
              {clientPlans.length === 0 ? (
                <EmptyState
                  title="هنوز برنامه‌ای اختصاص نیافته"
                  description="از کتابخانه برنامه جدیدی انتخاب کرده و به ورزشکار اختصاص دهید."
                  icon={<Dumbbell size={24} color={theme.colors.brandInk} strokeWidth={1.8} />}
                />
              ) : (
                clientPlans.map((plan) => {
                  const isActivePlan = plan.status === "ACTIVE";
                  const dayCount = plan.days?.length ?? 0;
                  const exerciseCount = (plan.days ?? []).reduce(
                    (total, day) => total + (day.exercises?.length ?? 0),
                    0,
                  );
                  const busyThis =
                    activatePlan.isPending && activatePlan.variables?.plan.id === plan.id;
                  return (
                    <Card key={plan.id} padded={false} style={{ padding: theme.spacing.md, gap: 8 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <View style={{ flex: 1, gap: 4 }}>
                          <View
                            style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}
                          >
                            <AppText variant="body" weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>
                              {plan.name}
                            </AppText>
                            <Badge label={`نسخه ${toPersianDigits(plan.revision_number ?? 1)}`} tone="primary" />
                            {isActivePlan ? (
                              <Badge label="فعال" tone="success" />
                            ) : plan.status === "DRAFT" ? (
                              <Badge label="پیش‌نویس" tone="warning" />
                            ) : null}
                          </View>
                          <AppText variant="caption" tone="muted" numberOfLines={1}>
                            {goalLabel(plan.goal)}
                            {plan.start_date
                              ? ` · شروع ${formatJalaliDate(plan.start_date, { format: "medium" })}`
                              : ""}
                          </AppText>
                        </View>
                        <Pressable
                          onPress={() => setVersionPlan(plan)}
                          hitSlop={10}
                          accessibilityRole="button"
                          accessibilityLabel="مشاهده نسخه و جزئیات برنامه"
                          style={{
                            padding: 8,
                            borderRadius: theme.radius.full,
                            backgroundColor: theme.colors.surfaceSubtle,
                          }}
                        >
                          <History size={16} color={theme.colors.textSecondary} strokeWidth={2} />
                        </Pressable>
                      </View>
                      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                        <MetaChip label={`${toPersianDigits(dayCount)} روز`} />
                        <MetaChip label={`${toPersianDigits(exerciseCount)} حرکت`} />
                      </View>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <Button
                          label="مشاهده جزئیات"
                          size="sm"
                          variant="secondary"
                          style={{ flex: 1 }}
                          onPress={() => setVersionPlan(plan)}
                        />
                        <Button
                          label="ویرایش"
                          size="sm"
                          variant="secondary"
                          style={{ flex: 1 }}
                          onPress={() => router.push(`/training/plans/${plan.id}` as never)}
                        />
                      </View>
                      {!isActivePlan ? (
                        <Button
                          label="انتخاب به‌عنوان برنامه فعال"
                          size="sm"
                          variant="outline"
                          icon={CheckCircle2}
                          loading={busyThis}
                          onPress={() => activatePlan.mutate({ plan })}
                        />
                      ) : null}
                    </Card>
                  );
                })
              )}

              <Button
                label="اختصاص برنامه جدید"
                variant="outline"
                icon={Plus}
                onPress={() => setAssignPlanOpen(true)}
                fullWidth
              />
            </View>
          ) : (
            <SessionTimeline
              sessions={workoutSessions.data ?? []}
              isLoading={workoutSessions.isLoading}
            />
          )}
        </View>
      )}

      {/* ── TAB 2: NUTRITION ───────────────────────────────────────── */}
      {activeTab === "nutrition" && (
        <View style={{ gap: theme.spacing.md }}>
          <UnderlineTabs
            value={nutritionSubView}
            onChange={(val) => setNutritionSubView(val as SubView)}
            options={[
              { key: "plans", label: "برنامه‌های غذایی" },
              { key: "logs", label: `گزارش مصرف (${toPersianDigits((nutritionLogs.data ?? []).length)})` },
            ]}
          />

          {nutritionSubView === "plans" ? (
            <View style={{ gap: theme.spacing.sm }}>
              {(nutritionPlans.data ?? []).length === 0 ? (
                <EmptyState
                  title="هنوز برنامه غذایی اختصاص نیافته"
                  description="از کتابخانه تغذیه برنامه‌ای به این ورزشکار اختصاص دهید."
                  icon={<Utensils size={24} color={theme.colors.brandInk} strokeWidth={1.8} />}
                />
              ) : (
                (nutritionPlans.data ?? []).map((plan) => {
                  const isActive = plan.is_active !== false;
                  const mealCount = plan.meals?.length ?? 0;
                  const foodCount = (plan.meals ?? []).reduce(
                    (total, meal) => total + ((meal as { food_items?: unknown[] }).food_items?.length ?? 0),
                    0,
                  );
                  const busyThis = activateNutrition.isPending && activateNutrition.variables?.id === plan.id;
                  return (
                    <Card key={plan.id} padded={false} style={{ padding: theme.spacing.md, gap: 8 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                        <View style={{ flex: 1, gap: 3 }}>
                          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                            <AppText variant="body" weight="semibold" numberOfLines={1} style={{ flexShrink: 1 }}>
                              {plan.name}
                            </AppText>
                            {isActive ? (
                              <Badge label="فعال" tone="success" />
                            ) : (
                              <Badge label="غیرفعال" tone="neutral" />
                            )}
                          </View>
                          <AppText variant="caption" tone="muted" numberOfLines={1}>
                            {plan.description || "دستورالعمل‌های غذایی"}
                          </AppText>
                        </View>
                        <ChevronLeft size={18} color={theme.colors.textMuted} strokeWidth={2} />
                      </View>
                      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                        <MetaChip label={`${toPersianDigits(mealCount)} وعده`} />
                        <MetaChip label={`${toPersianDigits(foodCount)} ماده`} />
                        <MetaChip
                          label={
                            plan.daily_calories_target
                              ? `${toPersianDigits(plan.daily_calories_target)} کالری`
                              : "کالری هدف —"
                          }
                        />
                      </View>
                      <View style={{ flexDirection: "row", gap: 8 }}>
                        <Button
                          label="ویرایش"
                          size="sm"
                          variant="secondary"
                          style={{ flex: 1 }}
                          onPress={() => router.push(`/nutrition/plans/${plan.id}` as never)}
                        />
                        {!isActive ? (
                          <Button
                            label="انتخاب به‌عنوان برنامه فعال"
                            size="sm"
                            variant="outline"
                            icon={CheckCircle2}
                            loading={busyThis}
                            style={{ flex: 1.4 }}
                            onPress={() => activateNutrition.mutate(plan)}
                          />
                        ) : null}
                      </View>
                    </Card>
                  );
                })
              )}

              <Button
                label="کتابخانه برنامه‌های تغذیه"
                variant="outline"
                icon={Utensils}
                onPress={() => router.push("/nutrition")}
                fullWidth
              />
            </View>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {nutritionLogs.isLoading ? (
                <SkeletonCard rows={3} />
              ) : (nutritionLogs.data ?? []).length === 0 ? (
                <Card>
                  <AppText variant="caption" tone="muted" center>
                    ورزشکار هنوز پایبندی یا وعده‌ای برای این دوره ثبت نکرده است.
                  </AppText>
                </Card>
              ) : (
                (nutritionLogs.data ?? []).map((log) => (
                  <Card key={log.id} padded={false} style={{ padding: theme.spacing.md, gap: 6 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <AppText variant="caption" weight="medium">
                        {formatJalaliDate(log.log_date, { format: "full" })}
                      </AppText>
                      <Badge
                        label={`${toPersianDigits(log.meals_followed?.length || 0)} وعده رعایت‌شده`}
                        tone="primary"
                      />
                    </View>
                    {log.notes ? (
                      <AppText variant="caption" tone="secondary">
                        یادداشت ورزشکار: {log.notes}
                      </AppText>
                    ) : null}
                  </Card>
                ))
              )}
            </View>
          )}
        </View>
      )}

      {/* ── TAB 3: PROGRESS ────────────────────────────────────────── */}
      {activeTab === "progress" && (
        <View style={{ gap: theme.spacing.md }}>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <StatTile
              label="وزن ثبت‌شده"
              value={latestMeasurement?.weight_kg ? `${toPersianDigits(latestMeasurement.weight_kg)} کیلو` : "—"}
              icon={<TrendingUp size={16} color={theme.colors.brandInk} strokeWidth={2} />}
              tone="brand"
            />
            <StatTile
              label="سنجش‌های بدن"
              value={toPersianDigits((measurements.data ?? []).length)}
              icon={<Ruler size={16} color={theme.colors.textSecondary} strokeWidth={2} />}
            />
          </View>

          {/* Measurements List */}
          {(measurements.data ?? []).length > 0 ? (
            <Card style={{ gap: 8 }}>
              <SectionHeader title="سنجش‌های دوره‌ای" />
              {(measurements.data ?? []).map((m) => (
                <View
                  key={m.id}
                  style={{
                    flexDirection: "row",
                    justifyContent: "space-between",
                    paddingVertical: 6,
                    borderBottomWidth: 1,
                    borderBottomColor: theme.colors.border,
                  }}
                >
                  <AppText variant="caption" weight="medium">
                    {formatJalaliDate(m.measured_at, { format: "medium" })}
                  </AppText>
                  <AppText variant="caption" tone="muted" numeric>
                    {[
                      m.weight_kg ? `${toPersianDigits(m.weight_kg)} کیلو` : null,
                      m.body_fat_percent ? `${toPersianDigits(m.body_fat_percent)}٪ چربی` : null,
                    ].filter(Boolean).join(" · ") || "—"}
                  </AppText>
                </View>
              ))}
            </Card>
          ) : null}

          {/* Photos Archive & Feedback */}
          <Card style={{ gap: 10 }}>
            <SectionHeader
              title="تصاویر پیشرفت"
              hint={`${toPersianDigits((progressPhotos.data ?? []).length)} تصویر`}
            />
            {(progressPhotos.data ?? []).length === 0 ? (
              <AppText variant="caption" tone="muted">
                هنوز تصویری از سوی این ورزشکار ثبت نشده است.
              </AppText>
            ) : (
              (progressPhotos.data ?? []).map((photo) => (
                <Card key={photo.id} padded={false} style={{ padding: theme.spacing.md, gap: 8 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <AppText variant="body" weight="medium">
                      نمای {photo.pose}
                    </AppText>
                    <MetaChip label={formatJalaliDate(photo.taken_at, { format: "medium" })} />
                  </View>

                  {photo.coach_feedback ? (
                    <View
                      style={{
                        padding: 8,
                        borderRadius: theme.radius.sm,
                        backgroundColor: theme.colors.surfaceSubtle,
                        gap: 4,
                      }}
                    >
                      <AppText variant="caption" weight="semibold" tone="brand">
                        بازخورد شما:
                      </AppText>
                      <AppText variant="caption" tone="secondary">
                        {photo.coach_feedback}
                      </AppText>
                    </View>
                  ) : null}

                  <Button
                    label={photo.coach_feedback ? "ویرایش بازخورد" : "ثبت بازخورد مربی"}
                    size="sm"
                    variant="outline"
                    onPress={() => {
                      setFeedbackPhoto(photo);
                      setFeedbackText(photo.coach_feedback || "");
                    }}
                  />
                </Card>
              ))
            )}
          </Card>
        </View>
      )}

      {/* ── TAB 4: NOTES ──────────────────────────────────────────── */}
      {activeTab === "notes" && (
        <Card style={{ gap: 10 }}>
          <SectionHeader
            title="یادداشت‌های محرمانه مربی"
            icon={<MessageSquare size={18} color={theme.colors.brandInk} strokeWidth={2} />}
          />
          <Input
            placeholder="سابقه پزشکی، آسیب‌دیدگی‌ها، توافق‌ها، رژیم مکمل…"
            value={notes}
            onChangeText={(value) => setNotesDraft(value)}
            multiline
            numberOfLines={5}
          />
          <Button
            label="ذخیره یادداشت"
            size="sm"
            variant={dirty ? "primary" : "secondary"}
            disabled={!dirty}
            loading={saveNotes.isPending}
            onPress={() => saveNotes.mutate()}
          />
        </Card>
      )}

      <PlanVersionSheet
        visible={Boolean(versionPlan)}
        plan={versionPlan}
        orgId={orgId}
        activating={activatePlan.isPending}
        onRestored={() => {
          void queryClient.invalidateQueries({ queryKey: ["client-adherence", orgId, clientId] });
        }}
        onClose={() => setVersionPlan(null)}
        onActivate={() => {
          if (versionPlan) activatePlan.mutate({ plan: versionPlan });
        }}
        onEdit={() => {
          if (!versionPlan) return;
          const id = versionPlan.id;
          setVersionPlan(null);
          router.push(`/training/plans/${id}` as never);
        }}
      />

      <AssignPlanSheet
        visible={assignPlanOpen}
        orgId={orgId}
        clientId={clientId}
        onClose={() => setAssignPlanOpen(false)}
      />

      <Dialog
        visible={Boolean(pendingActivate)}
        title="جایگزینی برنامه فعال"
        message={`«${pendingActivate?.name ?? ""}» به‌عنوان برنامه فعال تنظیم می‌شود و برنامه فعال قبلی جایگزین خواهد شد. سابقه تمرین‌ها حفظ می‌شود.`}
        confirmLabel="جایگزینی برنامه فعال"
        busy={activatePlan.isPending}
        onCancel={() => setPendingActivate(null)}
        onConfirm={() => {
          if (pendingActivate) activatePlan.mutate({ plan: pendingActivate, confirm: true });
        }}
      />

      {/* Coach Assignment Sheet */}
      <Sheet
        visible={assignOpen}
        onClose={() => setAssignOpen(false)}
        title="انتخاب مربی مسئول"
        description="تغییر مربی، تاریخچه تمرین‌ها و سنجش‌ها را حفظ می‌کند."
      >
        <View style={{ gap: 6 }}>
          {(coaches.data ?? []).map((coach) => {
            const active = client.primary_coach?.coach_membership_id === coach.membership_id;
            return (
              <Card
                key={coach.membership_id}
                padded={false}
                onPress={() => assign.mutate(coach.membership_id)}
                style={{
                  padding: theme.spacing.md,
                  borderColor: active ? theme.colors.selected : theme.colors.border,
                  backgroundColor: active ? theme.colors.primarySubtle : theme.colors.surface,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                  <Avatar name={coach.full_name} size={34} />
                  <View style={{ flex: 1 }}>
                    <AppText variant="body" weight="medium" numberOfLines={1}>
                      {coach.full_name}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {coach.role === "ORG_ADMIN" ? "مدیر" : "مربی"} ·{" "}
                      {toPersianDigits(coach.client_count)} ورزشکار
                    </AppText>
                  </View>
                  {active ? <Badge label="مسئول" tone="primary" /> : null}
                </View>
              </Card>
            );
          })}
        </View>
      </Sheet>

      {/* Archive / Unarchive Dialog */}
      <Dialog
        visible={archiveConfirmOpen}
        title={isArchived ? "خروج پرونده از بایگانی" : "بایگانی پرونده ورزشکار"}
        message={
          isArchived
            ? "آیا مایل به فعال‌سازی مجدد این پرونده هستید؟ ورزشکار دوباره در فهرست فعال‌ها قرار می‌گیرد."
            : "پرونده بایگانی‌شده به بخش بایگانی‌ها منتقل می‌شود و مربی مسئول آن موقتاً غیرفعال می‌شود."
        }
        confirmLabel={isArchived ? "فعال‌سازی" : "بایگانی"}
        destructive={!isArchived}
        onCancel={() => setArchiveConfirmOpen(false)}
        onConfirm={() => toggleArchive.mutate()}
      />

      {/* Coach Photo Feedback Sheet */}
      <Sheet
        visible={Boolean(feedbackPhoto)}
        onClose={() => setFeedbackPhoto(null)}
        title={`ثبت بازخورد: نمای ${feedbackPhoto?.pose || ""}`}
        description="این نظر به صورت اختصاصی برای ورزشکار در برگه پیشرفت او نمایش داده می‌شود."
        footer={
          <Button
            label="ثبت نظر"
            fullWidth
            loading={submitFeedback.isPending}
            onPress={() => submitFeedback.mutate()}
          />
        }
      >
        <View style={{ gap: theme.spacing.md }}>
          <Input
            placeholder="توصیه‌های مربی پیرامون تغییرات اسکلتی، عضلانی یا درصد چربی…"
            value={feedbackText}
            onChangeText={setFeedbackText}
            multiline
            numberOfLines={4}
          />
        </View>
      </Sheet>
    </AppScreen>
  );
}
