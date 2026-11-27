/**
 * Dossier workout timeline (card #52).
 *
 * The session-history list IS the coach's timeline: newest completion first,
 * today's completions visibly highlighted. Ordering and the day key both come
 * from `completed_at` (falling back to `started_at` for imported rows without
 * a stamp) through the shared activity helpers, so the list, the header badge
 * and the roster can never disagree.
 */
import { formatJalaliDate, toPersianDigits } from "@bashgino/domain";
import type { WorkoutSessionStatus, WorkoutSessionSummary } from "@bashgino/types";
import { View } from "react-native";

import { SkeletonCard } from "@/components/ui/layout";
import { Badge, Card, MetaChip, type BadgeTone } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { useTheme } from "@/theme";

import {
  ACTIVITY_COPY,
  isSessionCompletedToday,
  relativeWorkoutTime,
  sessionStamp,
  sessionTitle,
  sortSessionsNewestFirst,
} from "./activity";

const SESSION_STATUS: Record<WorkoutSessionStatus, { label: string; tone: BadgeTone }> = {
  COMPLETED: { label: "کامل‌شده", tone: "success" },
  IN_PROGRESS: { label: "در حال انجام", tone: "info" },
  ABANDONED: { label: "رها شده", tone: "neutral" },
};

export function SessionTimeline({
  sessions,
  isLoading,
}: {
  sessions: WorkoutSessionSummary[];
  isLoading?: boolean;
}) {
  const theme = useTheme();

  if (isLoading) return <SkeletonCard rows={3} />;

  if (sessions.length === 0) {
    return (
      <Card>
        <AppText variant="caption" tone="muted" center>
          هنوز جلسه تمرینی ثبت‌شده‌ای برای این ورزشکار وجود ندارد.
        </AppText>
      </Card>
    );
  }

  return (
    <View style={{ gap: theme.spacing.sm }}>
      {sortSessionsNewestFirst(sessions).map((session) => {
        const completedToday = isSessionCompletedToday(session);
        const status = SESSION_STATUS[session.status] ?? SESSION_STATUS.ABANDONED;
        const stamp = sessionStamp(session);
        const ago = relativeWorkoutTime(stamp);
        return (
          <Card
            key={session.id}
            testID={`dossier-session-${session.id}`}
            padded={false}
            style={{
              padding: theme.spacing.md,
              gap: theme.spacing.xs,
              ...(completedToday
                ? {
                    backgroundColor: theme.colors.successSubtle,
                    borderColor: theme.colors.successBorder,
                  }
                : null),
            }}
          >
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: theme.spacing.sm,
              }}
            >
              <AppText variant="body" weight="medium" numberOfLines={1} style={{ flex: 1 }}>
                {sessionTitle(session)}
              </AppText>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {completedToday ? <Badge label={ACTIVITY_COPY.fa.today} tone="success" /> : null}
                <Badge label={status.label} tone={status.tone} />
              </View>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              <MetaChip
                label={
                  ago
                    ? `${formatJalaliDate(stamp, { format: "medium", showTime: true })} · ${ago}`
                    : formatJalaliDate(stamp, { format: "medium", showTime: true })
                }
              />
              {session.completed_set_count ? (
                <MetaChip label={`${toPersianDigits(session.completed_set_count)} ست`} />
              ) : null}
              {session.total_volume_kg ? (
                <MetaChip label={`${toPersianDigits(Math.round(session.total_volume_kg))} کیلوگرم`} />
              ) : null}
            </View>
          </Card>
        );
      })}
    </View>
  );
}
