import { router } from "expo-router";
import {
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  Dumbbell,
  History,
  Moon,
  Play,
} from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { OfflineStatusLine } from "@/components/offline/OfflineStatus";
import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Badge, Card, EmptyState, MetaChip } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { WorkoutSessionPreviewSheet } from "@/components/workout/WorkoutSessionPreviewSheet";
import { PlanRhythm } from "@/features/workout/PlanRhythm";
import { sessionDurationSeconds } from "@/features/workout/manualDuration";
import { useWorkoutSessions } from "@/hooks/queries";
import { useOfflineWorkoutHub } from "@/hooks/useOfflineWorkout";
import { isoToday } from "@/services/offline/pack";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import { formatJalaliDate, isoWeekday, toPersianDigits, weekdayNameFa } from "@bashgino/domain";
import type { ScheduleOccurrence, WorkoutSessionSummary } from "@bashgino/types";

/** «۱۴ آذر ۱۴۰۵» → the day and month for the compact date tile. */
function jalaliDateParts(iso: string): { day: string; month: string } {
  const [day = "", month = ""] = formatJalaliDate(iso, { format: "medium" }).split(" ");
  return { day, month };
}

function minutesLabel(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "—";
  return `${toPersianDigits(Math.max(1, Math.round(seconds / 60)))} دقیقه`;
}

/** «۴ حرکت · ۱۲ ست · ~۲۰ دقیقه» — the one-line session summary. */
function sessionMeta(occurrence: ScheduleOccurrence): string {
  const pieces = [
    `${toPersianDigits(occurrence.day.exercise_count)} حرکت`,
    `${toPersianDigits(occurrence.day.set_count)} ست`,
  ];
  if (occurrence.day.estimated_duration_minutes) {
    pieces.push(`~${toPersianDigits(occurrence.day.estimated_duration_minutes)} دقیقه`);
  }
  return pieces.join(" · ");
}

function isoOfDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

/**
 * Workout hub — the Android mirror of the web `/workout` page.
 *
 * Branches on the active plan's `schedule_mode`: WEEKLY shows the 7-day strip
 * and the dated upcoming list, FLEXIBLE lists every plan day (suggested first)
 * and EXACT lists its dated sessions. The next session owns the rest-day
 * spotlight and is removed from the list below so it never appears twice.
 */
export default function WorkoutHubScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const todayIso = isoToday();
  const { schedule, pack, packLoaded, packStale, isOfflineFallback } =
    useOfflineWorkoutHub(orgId, todayIso);
  const sessionsQuery = useWorkoutSessions(orgId, 30);
  const [preview, setPreview] = useState<ScheduleOccurrence | null>(null);

  const plan = schedule.data?.plan ?? null;
  const occurrences = schedule.data?.occurrences ?? [];
  const isFlexible = plan?.schedule_mode === "FLEXIBLE";

  // "Today" is the phone's calendar day, not the server's `is_today` flag:
  // the backend runs on UTC and lags a Tehran evening by hours.
  const todayOccurrence = occurrences.find((item) => item.date === todayIso) ?? null;
  const upcomingAll = occurrences.filter((item) => item.date && item.date > todayIso);
  const spotlight = !todayOccurrence
    ? upcomingAll.find((item) => item.status !== "COMPLETED") ?? null
    : null;
  const upcomingList = (spotlight
    ? upcomingAll.filter((item) => item !== spotlight)
    : upcomingAll
  ).slice(0, 5);

  // Free plans: every day stays open forever. An in-progress draft owns the
  // hero, then the day pinned to today's weekday, then the first day — a
  // completed day is never removed from the list or treated as "all done".
  const todayWeekday = isoWeekday(todayIso);
  const flexSuggested = isFlexible
    ? occurrences.find(
        (item) =>
          item.day.weekday !== null &&
          item.day.weekday !== undefined &&
          item.day.weekday === todayWeekday,
      ) ?? null
    : null;
  const flexSuggestion = isFlexible
    ? occurrences.find((item) => item.status === "IN_PROGRESS") ??
      flexSuggested ??
      occurrences[0] ??
      null
    : null;

  const history = useMemo(() => sessionsQuery.data ?? [], [sessionsQuery.data]);
  const todaySession = useMemo(
    () =>
      history.find(
        (row) => row.started_at && isoOfDay(new Date(row.started_at)) === todayIso,
      ) ?? null,
    [history, todayIso],
  );
  // Day-specific "done today": a session for day A must never mark day B done.
  const sessionFor = (occurrence: ScheduleOccurrence) =>
    todaySession && todaySession.plan_day_id === occurrence.day.id ? todaySession : null;

  // A flexible occurrence is dateless, but resuming a live draft needs the
  // draft's own date (`?date=` finds it in the day detail) — so the hero's
  // in-progress suggestion borrows the date/weekday of its draft (card #163).
  const flexDraft =
    isFlexible && flexSuggestion?.status === "IN_PROGRESS"
      ? (schedule.data?.in_progress ?? []).find((draft) => draft.day.id === flexSuggestion.day.id) ??
        null
      : null;
  const flexHeroOccurrence =
    flexSuggestion && flexDraft
      ? { ...flexSuggestion, date: flexDraft.date, weekday: flexDraft.weekday }
      : flexSuggestion;

  // Live drafts (card #163): unfinished workouts of this plan on any date, so a
  // workout left yesterday is still one tap away. A draft already rendered as
  // the hero's «در جریان» card is not repeated.
  const heroDraftOccurrence = isFlexible
    ? flexHeroOccurrence?.status === "IN_PROGRESS"
      ? flexHeroOccurrence
      : null
    : todayOccurrence?.status === "IN_PROGRESS"
      ? todayOccurrence
      : null;
  const liveDrafts = (schedule.data?.in_progress ?? []).filter((draft) => {
    if (!heroDraftOccurrence || draft.day.id !== heroDraftOccurrence.day.id) return true;
    return (
      !isFlexible &&
      Boolean(heroDraftOccurrence.date) &&
      draft.date !== heroDraftOccurrence.date
    );
  });

  const loading = schedule.isLoading || (!schedule.data && !schedule.isError && !packLoaded);

  return (
    <AppScreen
      refreshing={schedule.isRefetching || sessionsQuery.isRefetching}
      onRefresh={() => {
        void schedule.refetch();
        void sessionsQuery.refetch();
      }}
      contentContainerStyle={{ gap: theme.spacing.lg }}
    >
      <OfflineStatusLine pack={pack} stale={packStale} usingPack={isOfflineFallback} />

      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="overline" weight="bold" tone="brand">
            پنل ورزشکار
          </AppText>
          <AppText variant="display" weight="extrabold">
            تمرین‌های من
          </AppText>
        </View>
        <Button
          label="تاریخچه"
          size="sm"
          variant="secondary"
          icon={History}
          iconPosition="start"
          onPress={() => router.push("/workout/history" as never)}
        />
      </View>

      {loading ? (
        <SkeletonCard rows={4} />
      ) : schedule.isError && !schedule.data ? (
        <ErrorState message="برنامه تمرینی بارگذاری نشد." onRetry={() => void schedule.refetch()} />
      ) : !plan ? (
        <EmptyState
          title="هنوز برنامه تمرینی فعالی نداری"
          description="مربی پس از ارزیابی، برنامه اختصاصی‌ات را فعال می‌کند و اولین جلسه‌ات همین‌جا ظاهر می‌شود."
          icon={<Dumbbell size={24} color={theme.colors.brandInk} strokeWidth={1.8} />}
        />
      ) : (
        <>
          <PlanRhythm schedule={schedule.data!} todayIso={todayIso} />

          {liveDrafts.length > 0 ? (
            <View style={{ gap: theme.spacing.sm }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingHorizontal: 2,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Play size={16} color={theme.colors.warning} strokeWidth={2.2} />
                  <AppText variant="subtitle" weight="extrabold" style={{ fontSize: 15 }}>
                    در جریان
                  </AppText>
                </View>
                <AppText variant="overline" weight="bold" tone="secondary">
                  {toPersianDigits(liveDrafts.length)} تمرین ناتمام
                </AppText>
              </View>
              {liveDrafts.map((draft) => (
                <Pressable
                  key={draft.client_session_uuid ?? `${draft.day.id}-${draft.date}`}
                  accessibilityRole="button"
                  accessibilityLabel={`ادامه تمرین ${draft.day.name}`}
                  onPress={() =>
                    router.push(`/workout/${draft.day.id}?date=${draft.date}` as never)
                  }
                  style={({ pressed }) => ({
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 12,
                    padding: theme.spacing.md,
                    borderRadius: theme.radius.lg,
                    borderWidth: 1.5,
                    borderColor: theme.colors.warningBorder,
                    backgroundColor: theme.colors.surface,
                    opacity: pressed ? 0.85 : 1,
                  })}
                >
                  <View
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: theme.radius.md,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: theme.colors.warningSubtle,
                    }}
                  >
                    <Play size={18} color={theme.colors.warning} strokeWidth={2.2} />
                  </View>
                  <View style={{ flex: 1, gap: 2 }}>
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        flexWrap: "wrap",
                      }}
                    >
                      <AppText variant="subtitle" weight="extrabold" numberOfLines={1}>
                        {draft.day.name}
                      </AppText>
                      <Badge label="در جریان" tone="warning" />
                    </View>
                    <AppText variant="caption" tone="secondary">
                      {toPersianDigits(draft.completed_sets)} از{" "}
                      {toPersianDigits(draft.day.set_count)} ست انجام شده ·{" "}
                      {formatJalaliDate(draft.date, { format: "medium" })}
                    </AppText>
                  </View>
                  <ChevronLeft size={18} color={theme.colors.textMuted} strokeWidth={2} />
                </Pressable>
              ))}
            </View>
          ) : null}

          {!isFlexible ? (
            <>
              {todayOccurrence ? (
                <TodayHero
                  occurrence={todayOccurrence}
                  session={sessionFor(todayOccurrence)}
                  planName={plan.name}
                />
              ) : (
                <RestHero next={spotlight} planName={plan.name} />
              )}

              {upcomingList.length > 0 ? (
                <View style={{ gap: theme.spacing.sm }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingHorizontal: 2,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <CalendarDays size={16} color={theme.colors.brandInk} strokeWidth={2.2} />
                      <AppText variant="subtitle" weight="extrabold" style={{ fontSize: 15 }}>
                        جلسه‌های بعدی
                      </AppText>
                    </View>
                    <View
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 2,
                        borderRadius: theme.radius.full,
                        backgroundColor: theme.colors.surfaceSubtle,
                      }}
                    >
                      <AppText variant="overline" weight="bold" tone="secondary">
                        {toPersianDigits(upcomingList.length)} جلسه آینده
                      </AppText>
                    </View>
                  </View>
                  {upcomingList.map((occurrence) => (
                    <SessionCard
                      key={`${occurrence.date}-${occurrence.day.id}`}
                      occurrence={occurrence}
                      onPress={() => setPreview(occurrence)}
                    />
                  ))}
                </View>
              ) : null}
            </>
          ) : (
            <>
              {flexHeroOccurrence ? (
                <TodayHero
                  occurrence={flexHeroOccurrence}
                  session={sessionFor(flexHeroOccurrence)}
                  planName={plan.name}
                  badge="پیشنهاد امروز"
                />
              ) : (
                <Card style={{ gap: 8 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                    <View
                      style={{
                        width: 44,
                        height: 44,
                        borderRadius: theme.radius.md,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: theme.colors.surfaceSubtle,
                      }}
                    >
                      <Moon size={20} color={theme.colors.brandInk} strokeWidth={2} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText variant="subtitle" weight="extrabold">
                        هنوز روز تمرینی ثبت نشده است
                      </AppText>
                      <AppText variant="caption" tone="secondary">
                        مربی هنوز جلسه‌ای برای برنامه «{plan.name}» اضافه نکرده است.
                      </AppText>
                    </View>
                  </View>
                </Card>
              )}

              {occurrences.length > 0 ? (
                <View style={{ gap: theme.spacing.sm }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                      paddingHorizontal: 2,
                    }}
                  >
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                      <Dumbbell size={16} color={theme.colors.brandInk} strokeWidth={2.2} />
                      <AppText variant="subtitle" weight="extrabold" style={{ fontSize: 15 }}>
                        همه جلسه‌ها
                      </AppText>
                    </View>
                    <AppText variant="overline" weight="bold" tone="secondary">
                      {toPersianDigits(occurrences.length)} جلسه
                    </AppText>
                  </View>
                  {occurrences.map((occurrence) => (
                    <SessionCard
                      key={`${occurrence.date ?? "flex"}-${occurrence.day.id}`}
                      occurrence={occurrence}
                      flexible
                      suggested={flexSuggested?.day.id === occurrence.day.id}
                      onPress={() => setPreview(occurrence)}
                    />
                  ))}
                </View>
              ) : null}
            </>
          )}

          <View style={{ gap: theme.spacing.sm }}>
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 2,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                <History size={16} color={theme.colors.brandInk} strokeWidth={2.2} />
                <AppText variant="subtitle" weight="extrabold" style={{ fontSize: 15 }}>
                  آخرین جلسه‌ها
                </AppText>
              </View>
              {history.length > 0 ? (
                <AppText variant="overline" weight="bold" tone="secondary">
                  {toPersianDigits(history.length)} جلسه ثبت‌شده
                </AppText>
              ) : null}
            </View>

            {history.length === 0 ? (
              <Card>
                <AppText variant="caption" tone="muted" center>
                  هر تمرینی که ثبت کنی، با تعداد ست‌ها و حجم کارش اینجا بایگانی می‌شود.
                </AppText>
              </Card>
            ) : (
              <>
                {history.slice(0, 3).map((session) => (
                  <HistoryRow key={session.id} session={session} />
                ))}
                {history.length > 3 ? (
                  <Button
                    label={`مشاهده همه تمرین‌ها (${toPersianDigits(history.length)})`}
                    variant="outline"
                    icon={History}
                    fullWidth
                    onPress={() => router.push("/workout/history" as never)}
                  />
                ) : null}
              </>
            )}
          </View>
        </>
      )}

      <WorkoutSessionPreviewSheet
        occurrence={preview}
        planName={plan?.name ?? ""}
        onClose={() => setPreview(null)}
      />
    </AppScreen>
  );
}

function TodayHero({
  occurrence,
  session,
  planName,
  badge,
}: {
  occurrence: ScheduleOccurrence;
  session: WorkoutSessionSummary | null;
  planName: string;
  badge?: string;
}) {
  const theme = useTheme();
  const done = occurrence.status === "COMPLETED" || Boolean(session);
  const dateLabel = occurrence.date
    ? formatJalaliDate(occurrence.date, { format: "medium" })
    : "بدون تاریخ مشخص — هر وقت آماده‌ای";
  const dayHref = `/workout/${occurrence.day.id}${occurrence.date ? `?date=${occurrence.date}` : ""}`;
  const sessionHref = `/session/${occurrence.day.id}${occurrence.date ? `?date=${occurrence.date}` : ""}`;
  // A live draft (card #161): the occurrence is «در جریان» — saved progress
  // waits on the server; the hero offers «ادامه تمرین», not «شروع تمرین».
  const inProgress = occurrence.status === "IN_PROGRESS";

  if (done) {
    return (
      <View
        style={{
          backgroundColor: theme.colors.successSubtle,
          borderRadius: theme.radius.lg,
          borderWidth: 1,
          borderColor: theme.colors.successBorder,
          padding: theme.spacing.lg,
          gap: theme.spacing.sm,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <CheckCircle2 size={16} color={theme.colors.success} strokeWidth={2.2} />
          <AppText variant="caption" weight="semibold" tone="success">
            تمرین امروز ثبت شد
          </AppText>
        </View>
        <View style={{ gap: 2 }}>
          <AppText variant="title" weight="extrabold">
            {occurrence.day.name}
          </AppText>
          <AppText variant="overline" tone="secondary">
            {dateLabel}
          </AppText>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {session ? (
            <>
              <MetaChip
                label={`${toPersianDigits(session.completed_set_count)} از ${toPersianDigits(session.set_count)} ست`}
              />
              <MetaChip label={minutesLabel(sessionDurationSeconds(session))} />
              {(session.total_volume_kg ?? 0) > 0 ? (
                <MetaChip
                  label={`${toPersianDigits(Math.round(session.total_volume_kg ?? 0))} کیلو`}
                />
              ) : null}
            </>
          ) : (
            <MetaChip label={`${toPersianDigits(occurrence.day.exercise_count)} حرکت`} />
          )}
        </View>
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button
              label="مشاهده جلسه امروز"
              variant="secondary"
              fullWidth
              onPress={() => router.push(dayHref as never)}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label="تمرین مجدد"
              icon={Play}
              fullWidth
              onPress={() => router.push(sessionHref as never)}
            />
          </View>
        </View>
      </View>
    );
  }

  const estimate = occurrence.day.estimated_duration_minutes;
  const rgb = theme.colors.rgb("color-primary");
  const accentBorder = rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.25)` : theme.colors.primary;

  const metrics = [
    { label: "تعداد حرکت", value: `${toPersianDigits(occurrence.day.exercise_count)} حرکت` },
    { label: "تعداد کل ست", value: `${toPersianDigits(occurrence.day.set_count)} ست` },
    { label: "زمان تخمینی", value: estimate ? `${toPersianDigits(estimate)} دقیقه` : "—" },
  ];

  return (
    <View
      style={{
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.lg,
        borderWidth: 2,
        borderColor: accentBorder,
        padding: theme.spacing.lg,
        gap: theme.spacing.sm,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            backgroundColor: inProgress
              ? theme.colors.warningSubtle
              : theme.colors.primarySubtle,
            borderRadius: theme.radius.full,
            paddingHorizontal: 10,
            paddingVertical: 4,
          }}
        >
          <View
            style={{
              width: 6,
              height: 6,
              borderRadius: 3,
              backgroundColor: inProgress ? theme.colors.warning : theme.colors.primary,
            }}
          />
          <AppText
            variant="overline"
            weight="extrabold"
            tone={inProgress ? undefined : "brand"}
            style={inProgress ? { color: theme.colors.warning } : undefined}
          >
            {inProgress ? "در جریان" : (badge ?? "تمرین امروز")}
          </AppText>
        </View>
        <AppText variant="overline" weight="bold" tone="secondary">
          {dateLabel}
        </AppText>
      </View>

      <View>
        <AppText variant="title" weight="extrabold">
          {occurrence.day.name}
        </AppText>
        <AppText variant="caption" tone="secondary" style={{ marginTop: 2 }}>
          برنامه فعال: {planName} •{" "}
          {inProgress ? "در جریان — پیشرفت شما ذخیره شده است" : "آماده شروع جلسه"}
        </AppText>
      </View>

      <View
        style={{
          flexDirection: "row",
          backgroundColor: theme.colors.surfaceSubtle,
          borderRadius: theme.radius.md,
          borderWidth: 1,
          borderColor: theme.colors.border,
          paddingVertical: 10,
        }}
      >
        {metrics.map((metric, index) => (
          <View
            key={metric.label}
            style={{
              flex: 1,
              alignItems: "center",
              gap: 2,
              ...(index > 0
                ? { borderStartWidth: 1, borderStartColor: theme.colors.border }
                : null),
            }}
          >
            <AppText variant="overline" tone="muted" style={{ fontSize: 10 }}>
              {metric.label}
            </AppText>
            <AppText variant="caption" weight="extrabold">
              {metric.value}
            </AppText>
          </View>
        ))}
      </View>

      <Button
        label={inProgress ? "ادامه تمرین" : "شروع تمرین"}
        size="lg"
        icon={Play}
        fullWidth
        onPress={() => router.push((inProgress ? sessionHref : dayHref) as never)}
      />
    </View>
  );
}

function RestHero({ next, planName }: { next: ScheduleOccurrence | null; planName: string }) {
  const theme = useTheme();
  const rgb = theme.colors.rgb("color-primary");
  const softBorder = rgb ? `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0.15)` : theme.colors.border;

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          backgroundColor: theme.colors.primarySubtle,
          borderRadius: theme.radius.lg,
          borderWidth: 1,
          borderColor: softBorder,
          padding: theme.spacing.md,
        }}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <AppText variant="overline" weight="bold" tone="brand">
            ریکاوری فعال
          </AppText>
          <AppText variant="subtitle" weight="extrabold">
            امروز روز استراحت است
          </AppText>
          <AppText variant="caption" tone="secondary">
            ریکاوری فعال بخشی از برنامه «{planName}» است.
          </AppText>
        </View>
        <View
          style={{
            width: 48,
            height: 48,
            borderRadius: theme.radius.md,
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: theme.colors.surface,
          }}
        >
          <Moon size={22} color={theme.colors.brandInk} strokeWidth={2} />
        </View>
      </View>

      {next && next.date ? (
        <View
          style={{
            backgroundColor: theme.colors.surface,
            borderRadius: theme.radius.lg,
            borderWidth: 1,
            borderColor: theme.colors.border,
            padding: theme.spacing.md,
            gap: theme.spacing.sm,
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 4,
                  backgroundColor: theme.colors.primary,
                }}
              />
              <AppText variant="caption" weight="extrabold" tone="secondary">
                جلسه بعدی شما
              </AppText>
            </View>
            <Badge label="برنامه‌ریزی‌شده" tone="neutral" />
          </View>
          <View style={{ gap: 2 }}>
            <AppText variant="subtitle" weight="extrabold">
              {next.weekday !== null ? `${weekdayNameFa(next.weekday)}، ` : ""}
              {formatJalaliDate(next.date, { format: "medium" })}
            </AppText>
            <AppText variant="caption" weight="semibold" tone="secondary">
              {next.day.name}
            </AppText>
            <AppText variant="overline" tone="secondary">
              {toPersianDigits(next.day.exercise_count)} حرکت •{" "}
              {toPersianDigits(next.day.set_count)} ست
              {next.day.estimated_duration_minutes
                ? ` • ~${toPersianDigits(next.day.estimated_duration_minutes)} دقیقه`
                : ""}
            </AppText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="مشاهده برنامه جلسه"
            onPress={() => router.push(`/workout/${next.day.id}?date=${next.date}` as never)}
            style={{
              height: 44,
              borderRadius: theme.radius.md,
              backgroundColor: theme.colors.inverseSurface,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <AppText variant="caption" weight="bold" style={{ color: theme.colors.inverseText }}>
              مشاهده برنامه جلسه
            </AppText>
            <ChevronLeft size={16} color={theme.colors.inverseText} strokeWidth={2.4} />
          </Pressable>
        </View>
      ) : null}
    </View>
  );
}

function SessionCard({
  occurrence,
  flexible = false,
  suggested = false,
  onPress,
}: {
  occurrence: ScheduleOccurrence;
  flexible?: boolean;
  /** Free-program card flagged as today's suggestion. */
  suggested?: boolean;
  onPress: () => void;
}) {
  const theme = useTheme();
  const completed = occurrence.status === "COMPLETED";
  const parts = occurrence.date ? jalaliDateParts(occurrence.date) : null;
  const timing = occurrence.date
    ? `${occurrence.weekday !== null && occurrence.weekday !== undefined ? `${weekdayNameFa(occurrence.weekday)} · ` : ""}${formatJalaliDate(occurrence.date, { format: "medium" })}`
    : occurrence.weekday !== null && occurrence.weekday !== undefined
      ? weekdayNameFa(occurrence.weekday)
      : "آزاد";
  const meta = `${flexible ? `${timing} · ` : ""}${sessionMeta(occurrence)}`;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={occurrence.day.name}
      onPress={onPress}
      style={{
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: theme.spacing.md,
        flexDirection: "row",
        alignItems: "center",
        gap: 12,
      }}
    >
      {parts ? (
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: theme.radius.md,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.surfaceSubtle,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <AppText weight="extrabold" numeric style={{ fontSize: 16 }}>
            {parts.day}
          </AppText>
          <AppText variant="overline" weight="bold" tone="brand" style={{ marginTop: 2 }}>
            {parts.month}
          </AppText>
        </View>
      ) : (
        <View
          style={{
            width: 56,
            height: 56,
            borderRadius: theme.radius.md,
            borderWidth: 1,
            borderColor: theme.colors.border,
            backgroundColor: theme.colors.primarySubtle,
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <Dumbbell size={20} color={theme.colors.brandInk} strokeWidth={2.2} />
        </View>
      )}

      <View style={{ flex: 1, gap: 3 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
          <AppText
            variant="subtitle"
            weight="extrabold"
            numberOfLines={1}
            style={{ fontSize: 15, flexShrink: 1 }}
          >
            {occurrence.day.name}
          </AppText>
          {!flexible && parts ? (
            <AppText variant="overline" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
              {timing}
            </AppText>
          ) : null}
          {suggested ? <Badge label="پیشنهاد امروز" tone="primary" /> : null}
          {occurrence.status === "IN_PROGRESS" && !completed ? (
            <Badge label="در جریان" tone="warning" />
          ) : null}
          {completed ? <Badge label="ثبت‌شده" tone="success" /> : null}
        </View>
        <AppText variant="caption" tone="secondary" numberOfLines={1}>
          {meta}
        </AppText>
      </View>

      <View
        style={{
          width: 32,
          height: 32,
          borderRadius: 16,
          backgroundColor: theme.colors.surfaceSubtle,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        {completed ? (
          <CheckCircle2 size={16} color={theme.colors.success} strokeWidth={2.2} />
        ) : (
          <ChevronLeft size={16} color={theme.colors.textMuted} strokeWidth={2.2} />
        )}
      </View>
    </Pressable>
  );
}

function HistoryRow({ session }: { session: WorkoutSessionSummary }) {
  const theme = useTheme();
  const partial = session.status !== "COMPLETED";
  const incomplete = !partial && session.completed_set_count < session.set_count;
  const duration = sessionDurationSeconds(session);
  const date = session.started_at ? isoOfDay(new Date(session.started_at)) : null;

  const content = (
    <View
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
        backgroundColor: theme.colors.surface,
        borderRadius: theme.radius.lg,
        borderWidth: 1,
        borderColor: theme.colors.border,
        padding: theme.spacing.md,
      }}
    >
      <View style={{ flex: 1, gap: 2 }}>
        <AppText variant="body" weight="bold" numberOfLines={1}>
          {session.plan_day_name ?? session.plan_name ?? "جلسه تمرینی"}
        </AppText>
        <AppText variant="overline" tone="secondary" numberOfLines={1}>
          {formatJalaliDate(session.started_at, { format: "medium" })} ·{" "}
          {toPersianDigits(session.completed_set_count)} از {toPersianDigits(session.set_count)} ست
          {duration !== null ? ` · ${minutesLabel(duration)}` : ""}
          {(session.total_volume_kg ?? 0) > 0
            ? ` · ${toPersianDigits(Math.round(session.total_volume_kg ?? 0))} کیلو`
            : ""}
        </AppText>
      </View>
      {partial ? (
        <Badge label="نیمه‌کاره" tone="warning" />
      ) : incomplete ? (
        <Badge label="ثبت ناقص" tone="warning" />
      ) : (
        <Badge label="تکمیل شد" tone="success" />
      )}
    </View>
  );

  if (!session.plan_day_id || !date) return content;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={session.plan_day_name ?? "جلسه تمرینی"}
      onPress={() => router.push(`/workout/${session.plan_day_id}?date=${date}` as never)}
    >
      {content}
    </Pressable>
  );
}
