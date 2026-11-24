import { useMutation, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import {
  Archive,
  CalendarRange,
  ChevronLeft,
  Dumbbell,
  MessageSquare,
  Phone,
  Ruler,
  TrendingUp,
  UserCog,
  Utensils,
} from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ErrorState, SkeletonCard, StatTile } from "@/components/ui/layout";
import { Dialog, Sheet, useSnackbar } from "@/components/ui/overlay";
import { Avatar, Badge, Card, Divider, EmptyState, MetaChip, SectionHeader } from "@/components/ui/surface";
import { SegmentedTabs, UnderlineTabs } from "@/components/ui/tabs";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { useClientDetail, useOrgCoaches, useTrainingPlans } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { qk, queryClient } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import { formatJalaliDate, toPersianDigits } from "@bashgino/domain";
import type { BodyMeasurement, NutritionLog, NutritionPlan, ProgressPhoto, WorkoutSessionSummary } from "@bashgino/types";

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

  // Workout Session Logs
  const workoutSessions = useQuery<WorkoutSessionSummary[]>({
    queryKey: ["client-workout-sessions", orgId, clientId],
    queryFn: () => api.getWorkoutSessions(orgId as string, { clientId }),
    enabled: Boolean(orgId && clientId),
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

  // Navigation and dialog states
  const [activeTab, setActiveTab] = useState<DossierTab>("training");
  const [trainingSubView, setTrainingSubView] = useState<SubView>("plans");
  const [nutritionSubView, setNutritionSubView] = useState<SubView>("plans");

  const [notesDraft, setNotesDraft] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [archiveConfirmOpen, setArchiveConfirmOpen] = useState(false);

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

  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching}
      onRefresh={() => {
        void query.refetch();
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
            <MetaChip label={`عضویت: ${formatJalaliDate(client.created_at, { format: "medium" })}`} />
          </View>
        </View>
      </View>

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
                clientPlans.map((plan) => (
                  <Card
                    key={plan.id}
                    padded={false}
                    onPress={() => router.push(`/training/plans/${plan.id}` as never)}
                    style={{ padding: theme.spacing.md, gap: 4 }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <AppText variant="body" weight="medium" numberOfLines={1}>
                          {plan.name}
                        </AppText>
                        <AppText variant="caption" tone="muted" numberOfLines={1}>
                          {plan.status === "ACTIVE" ? "فعال" : plan.status === "DRAFT" ? "پیش‌نویس" : plan.status}
                          {plan.start_date ? ` · شروع ${formatJalaliDate(plan.start_date, { format: "medium" })}` : ""}
                        </AppText>
                      </View>
                      <ChevronLeft size={18} color={theme.colors.textMuted} strokeWidth={2} />
                    </View>
                  </Card>
                ))
              )}

              <Button
                label="انتخاب برنامه از کتابخانه"
                variant="outline"
                icon={CalendarRange}
                onPress={() => router.push("/training")}
                fullWidth
              />
            </View>
          ) : (
            <View style={{ gap: theme.spacing.sm }}>
              {workoutSessions.isLoading ? (
                <SkeletonCard rows={3} />
              ) : (workoutSessions.data ?? []).length === 0 ? (
                <Card>
                  <AppText variant="caption" tone="muted" center>
                    هنوز جلسه تمرینی ثبت‌شده‌ای برای این ورزشکار وجود ندارد.
                  </AppText>
                </Card>
              ) : (
                (workoutSessions.data ?? []).map((session) => (
                  <Card key={session.id} padded={false} style={{ padding: theme.spacing.md, gap: 6 }}>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <AppText variant="body" weight="medium">
                        {session.plan_day_name || session.plan_name || "جلسه تمرین"}
                      </AppText>
                      <Badge
                        label={session.status === "COMPLETED" ? "کامل‌شده" : "در حال انجام"}
                        tone={session.status === "COMPLETED" ? "success" : "info"}
                      />
                    </View>
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
                      <MetaChip label={formatJalaliDate(session.started_at, { format: "medium" })} />
                      {session.completed_set_count ? (
                        <MetaChip label={`${toPersianDigits(session.completed_set_count)} ست`} />
                      ) : null}
                      {session.total_volume_kg ? (
                        <MetaChip label={`${toPersianDigits(Math.round(session.total_volume_kg))} کیلوگرم`} />
                      ) : null}
                    </View>
                  </Card>
                ))
              )}
            </View>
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
                (nutritionPlans.data ?? []).map((plan) => (
                  <Card
                    key={plan.id}
                    padded={false}
                    onPress={() => router.push(`/nutrition/plans/${plan.id}` as never)}
                    style={{ padding: theme.spacing.md, gap: 4 }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <View style={{ flex: 1 }}>
                        <AppText variant="body" weight="medium" numberOfLines={1}>
                          {plan.name}
                        </AppText>
                        <AppText variant="caption" tone="muted">
                          {plan.daily_calories_target ? `${toPersianDigits(plan.daily_calories_target)} کالری · ` : ""}
                          {plan.meals?.length ? `${toPersianDigits(plan.meals.length)} وعده` : ""}
                        </AppText>
                      </View>
                      <ChevronLeft size={18} color={theme.colors.textMuted} strokeWidth={2} />
                    </View>
                  </Card>
                ))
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
