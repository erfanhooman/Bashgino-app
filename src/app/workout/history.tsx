import { router } from "expo-router";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Clock, Dumbbell, Flame, Pencil } from "lucide-react-native";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonCard, StatTile } from "@/components/ui/layout";
import { Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, SectionHeader } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { DurationField } from "@/features/workout/DurationField";
import {
  manualDurationError,
  sessionDurationSeconds,
  type ManualDuration,
} from "@/features/workout/manualDuration";
import { useWorkoutSessions } from "@/hooks/queries";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { ApiError } from "@/services/api/client";
import { updateWorkoutSession } from "@/services/api/endpoints";
import { qk } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import { formatJalaliDate, toPersianDigits } from "@bashgino/domain";
import type { WorkoutSessionSummary } from "@bashgino/types";

/**
 * A known length → «۴۵ دقیقه». Unknown (`null`) is an em-dash: a row whose
 * duration was never recorded must never read as ۰ (card #51). A hand-logged
 * value wins over the stopwatch delta — see `sessionDurationSeconds`.
 */
const formatDuration = (seconds: number | null) => {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return "—";
  const minutes = Math.max(1, Math.round(seconds / 60));
  return `${toPersianDigits(minutes)} دقیقه`;
};

/**
 * PATCH failures keep the web client's fa copy. The API's own 400/403/404
 * sentences are English, and the sheet must stay open so the trainee can fix
 * the value instead of losing it to a toast.
 */
function editErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 400) {
      return "مدت واردشده معتبر نیست؛ عددی بین ۱ تا ۱۴۴۰ دقیقه بگذار.";
    }
    if (error.status === 403) return "اجازهٔ ویرایش این جلسه را نداری.";
    if (error.status === 404) return "این جلسه پیدا نشد.";
  }
  return error instanceof Error ? error.message : "ویرایش مدت انجام نشد.";
}

/**
 * Practice history.
 *
 * Answers "how much have I actually trained?" with lifetime totals on top,
 * then every logged session grouped by Persian month.
 *
 * Card #51: the manually typed length is the row's source of truth and is
 * editable in place (PATCH /workout-sessions/<id>/), because a trainee who
 * forgot the stopwatch logs "I trained 50 minutes" after the fact.
 */
export default function WorkoutHistoryScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const query = useWorkoutSessions(orgId, 100);
  const queryClient = useQueryClient();
  const { show } = useSnackbar();
  const online = useOnlineStatus();

  const sessions = useMemo(() => query.data ?? [], [query.data]);
  const stats = useMemo(() => {
    const completed = sessions.filter((session) => session.status === "COMPLETED");
    const partial = sessions.length - completed.length;
    const duration = sessions.reduce(
      (total, session) => total + (sessionDurationSeconds(session) ?? 0),
      0,
    );
    const volume = sessions.reduce((total, session) => total + (session.total_volume_kg ?? 0), 0);
    const sets = sessions.reduce((total, session) => total + session.completed_set_count, 0);
    return { completed: completed.length, partial, duration, volume, sets };
  }, [sessions]);

  const monthGroups = useMemo(() => {
    const map = new Map<string, typeof sessions>();
    for (const session of sessions) {
      const parts = formatJalaliDate(session.started_at, { format: "short" }).split(" ");
      const month = parts.length >= 3 ? parts.slice(1).join(" ") : formatJalaliDate(session.started_at);
      const list = map.get(month) ?? [];
      list.push(session);
      map.set(month, list);
    }
    return Array.from(map.entries());
  }, [sessions]);

  // In-place duration edit (card #51). The PATCH answers the updated summary
  // row, so the cache is patched from it instead of refetching the list.
  const [editing, setEditing] = useState<WorkoutSessionSummary | null>(null);
  const [draft, setDraft] = useState<ManualDuration>(null);
  const draftInvalid = manualDurationError(draft) !== null;

  const openEditor = (session: WorkoutSessionSummary) => {
    setEditing(session);
    setDraft(session.duration_minutes ?? null);
  };

  const save = useMutation({
    mutationFn: ({ id, minutes }: { id: string; minutes: ManualDuration }) =>
      updateWorkoutSession(orgId as string, id, { duration_minutes: minutes }),
    onSuccess: (updated) => {
      queryClient.setQueryData<WorkoutSessionSummary[]>(qk.sessions(orgId), (rows) =>
        rows ? rows.map((row) => (row.id === updated.id ? { ...row, ...updated } : row)) : rows,
      );
      setEditing(null);
      show("مدت جلسه به‌روز شد.", "success");
    },
    onError: (error) => {
      show(editErrorMessage(error), "error");
    },
  });

  const submitEdit = () => {
    if (!editing) return;
    save.mutate({ id: editing.id, minutes: draft });
  };

  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      contentContainerStyle={{ gap: theme.spacing.lg }}
    >
      <Button label="بازگشت" variant="ghost" size="sm" onPress={() => router.back()} style={{ alignSelf: "flex-start" }} />

      <View style={{ gap: 4 }}>
        <AppText variant="display" weight="extrabold">
          تاریخچه تمرین
        </AppText>
        <AppText variant="caption" tone="secondary">
          {toPersianDigits(sessions.length)} جلسه ثبت‌شده
          {stats.partial > 0 ? ` · ${toPersianDigits(stats.partial)} جلسه نیمه‌کاره` : ""}
        </AppText>
      </View>

      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        <StatTile
          label="جلسه کامل"
          value={toPersianDigits(stats.completed)}
          icon={<Activity size={16} color={theme.colors.brandInk} strokeWidth={2} />}
          tone="brand"
        />
        <StatTile
          label="ست ثبت‌شده"
          value={toPersianDigits(stats.sets)}
          icon={<Dumbbell size={16} color={theme.colors.textSecondary} strokeWidth={2} />}
        />
      </View>
      <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
        <StatTile
          label="زمان تمرین"
          value={formatDuration(stats.duration)}
          icon={<Clock size={16} color={theme.colors.textSecondary} strokeWidth={2} />}
        />
        <StatTile
          label="حجم کل"
          value={stats.volume > 0 ? `${toPersianDigits(Math.round(stats.volume))} کیلو` : "—"}
          icon={<Flame size={16} color={theme.colors.warning} strokeWidth={2} />}
          tone="warning"
        />
      </View>

      {query.isLoading ? (
        <SkeletonCard rows={5} />
      ) : query.isError ? (
        <ErrorState message="تاریخچه بارگذاری نشد." onRetry={() => void query.refetch()} />
      ) : sessions.length === 0 ? (
        <Card>
          <AppText variant="caption" tone="secondary">
            هنوز جلسه‌ای ثبت نکرده‌اید.
          </AppText>
        </Card>
      ) : (
        <View style={{ gap: theme.spacing.xl }}>
          {monthGroups.map(([month, rows]) => (
            <View key={month} style={{ gap: theme.spacing.sm }}>
              <SectionHeader title={month} hint={`${toPersianDigits(rows.length)} جلسه`} />
              {rows.map((session) => (
                <Card
                  key={session.id}
                  padded={false}
                  onPress={() => openEditor(session)}
                  accessibilityLabel={`ویرایش مدت جلسه ${session.plan_day_name ?? "تمرین"}`}
                  style={{ padding: theme.spacing.md, gap: 6 }}
                >
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: theme.radius.sm,
                        alignItems: "center",
                        justifyContent: "center",
                        backgroundColor: theme.colors.primarySubtle,
                      }}
                    >
                      <Activity size={17} color={theme.colors.brandInk} strokeWidth={2} />
                    </View>
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText variant="body" weight="medium" numberOfLines={1}>
                        {session.plan_day_name ?? "جلسه تمرین"}
                      </AppText>
                      <AppText variant="caption" tone="muted">
                        {formatJalaliDate(session.started_at, { format: "medium", showTime: true })}
                      </AppText>
                    </View>
                    <View style={{ alignItems: "flex-end", gap: 3 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                        {session.duration_minutes !== null ? (
                          <Badge label="دستی" tone="primary" />
                        ) : null}
                        {session.status !== "COMPLETED" ? <Badge label="نیمه‌کاره" tone="warning" /> : null}
                      </View>
                      <AppText variant="overline" tone="muted" numeric>
                        {toPersianDigits(session.completed_set_count)} ست ·{" "}
                        {formatDuration(sessionDurationSeconds(session))}
                      </AppText>
                    </View>
                    <Pencil size={13} color={theme.colors.textMuted} strokeWidth={2} />
                  </View>

                  {session.client_notes ? (
                    <View
                      style={{
                        paddingTop: 6,
                        marginTop: 4,
                        borderTopWidth: 1,
                        borderTopColor: theme.colors.border,
                      }}
                    >
                      <AppText variant="caption" tone="secondary">
                        یادداشت: {session.client_notes}
                      </AppText>
                    </View>
                  ) : null}
                </Card>
              ))}
            </View>
          ))}
        </View>
      )}

      {/* Card #51 — correct the length of one session, or clear it back to auto. */}
      <Sheet
        visible={editing !== null}
        onClose={() => setEditing(null)}
        title="مدت جلسه"
        description={
          editing
            ? `${editing.plan_day_name ?? "جلسه تمرین"} · ${formatJalaliDate(editing.started_at, {
                format: "medium",
              })}`
            : undefined
        }
        footer={
          <View style={{ gap: 8 }}>
            {!online ? (
              <AppText variant="caption" tone="warning">
                برای ویرایش مدت جلسه به اینترنت نیاز است.
              </AppText>
            ) : null}
            <Button
              label="ذخیره"
              size="lg"
              loading={save.isPending}
              disabled={!online || draftInvalid || save.isPending}
              onPress={submitEdit}
            />
            <Button label="انصراف" variant="ghost" onPress={() => setEditing(null)} />
          </View>
        }
      >
        <View style={{ gap: theme.spacing.md }}>
          <DurationField
            value={draft}
            onChange={setDraft}
            autoMinutes={
              editing && editing.duration_minutes === null && editing.duration_seconds !== null
                ? Math.round(editing.duration_seconds / 60)
                : null
            }
            testID="history-duration-input"
          />
          <AppText variant="caption" tone="muted">
            این مقدار در همین کارت، در تاریخچه و در جمع زمان تمرین اعمال می‌شود. «خودکار» آن را پاک
            می‌کند تا مدت از زمان شروع و پایان جلسه محاسبه شود.
          </AppText>
        </View>
      </Sheet>
    </AppScreen>
  );
}
