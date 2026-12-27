import { router } from "expo-router";
import { Check, Dumbbell } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { AppText } from "@/components/ui/text";
import { useTheme } from "@/theme";
import {
  dateOfWeekday,
  isoWeekday,
  toPersianDigits,
  weekdayNameFa,
} from "@bashgino/domain";
import type { PlanSummaryDay, ScheduleOccurrence, WorkoutSchedule } from "@bashgino/types";

/** Short weekday glyphs shown inside the 7-day strip (شنبه … جمعه). */
const SHORT_WEEKDAYS = ["ش", "۱ش", "۲ش", "۳ش", "۴ش", "۵ش", "ج"];

const MODE_LABEL: Record<string, string> = {
  WEEKLY: "تکرار هفتگی",
  FLEXIBLE: "برنامه آزاد",
};

function fallbackDay(occurrence: ScheduleOccurrence): PlanSummaryDay {
  return {
    id: occurrence.day.id,
    day_number: occurrence.day.day_number,
    name: occurrence.day.name,
    weekday: occurrence.day.weekday,
    exercise_count: occurrence.day.exercise_count,
    set_count: occurrence.day.set_count,
    estimated_duration_minutes: occurrence.day.estimated_duration_minutes,
  };
}

/**
 * The active-program card: program chip + rhythm strip — the Android mirror of
 * the web `WorkoutPlanRhythm`.
 *
 * WEEKLY plans draw the 7-day strip (workout days are tappable, rest days are
 * not; the cycle repeats forever). A FLEXIBLE plan has no calendar and lists
 * every plan day as a chip (the suggested one highlighted) — always open,
 * never consumed.
 */
export function PlanRhythm({
  schedule,
  todayIso,
}: {
  schedule: WorkoutSchedule;
  todayIso: string;
}) {
  const theme = useTheme();
  const plan = schedule.plan;
  if (!plan) return null;

  const mode = plan.schedule_mode || "WEEKLY";
  const occurrences = schedule.occurrences ?? [];
  const planDays: PlanSummaryDay[] = plan.days?.length
    ? plan.days
    : occurrences.map(fallbackDay);

  const byWeekday = new Map<number, PlanSummaryDay>();
  planDays.forEach((day) => {
    if (day.weekday !== null && day.weekday !== undefined && !byWeekday.has(day.weekday)) {
      byWeekday.set(day.weekday, day);
    }
  });
  occurrences.forEach((occurrence) => {
    if (
      occurrence.weekday !== null &&
      occurrence.weekday !== undefined &&
      !byWeekday.has(occurrence.weekday)
    ) {
      byWeekday.set(occurrence.weekday, fallbackDay(occurrence));
    }
  });

  const modeLabel = MODE_LABEL[mode] ?? MODE_LABEL.WEEKLY;
  const countLabel =
    mode === "WEEKLY"
      ? `${toPersianDigits(byWeekday.size)} روز تمرین در هفته`
      : mode === "FLEXIBLE"
        ? `${toPersianDigits(occurrences.length || planDays.length)} جلسه در برنامه`
        : `${toPersianDigits(planDays.length)} جلسه`;

  return (
    <View
      accessibilityLabel="برنامه تمرینی فعال"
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
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            flexShrink: 1,
            backgroundColor: theme.colors.surfaceSubtle,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: theme.radius.md,
            paddingHorizontal: 10,
            paddingVertical: 5,
          }}
        >
          <View
            style={{
              width: 8,
              height: 8,
              borderRadius: 4,
              backgroundColor: theme.colors.success,
            }}
          />
          <AppText variant="caption" weight="bold" tone="secondary" numberOfLines={1} style={{ flexShrink: 1 }}>
            برنامه فعال: {plan.name}
          </AppText>
          <AppText variant="overline" tone="muted">
            • {modeLabel}
          </AppText>
        </View>
        <AppText variant="overline" weight="bold" tone="muted">
          {countLabel}
        </AppText>
      </View>

      {mode === "WEEKLY" && (
        <View accessibilityLabel="روزهای هفته" style={{ flexDirection: "row", gap: 6 }}>
          {SHORT_WEEKDAYS.map((shortLabel, weekday) => {
            const day = byWeekday.get(weekday);
            const isToday = weekday === isoWeekday(todayIso);
            const dateIso = dateOfWeekday(weekday, todayIso);
            const backgroundColor = isToday
              ? theme.colors.primary
              : day
                ? theme.colors.primarySubtle
                : theme.colors.surfaceSubtle;
            const borderColor = isToday
              ? theme.colors.primary
              : day
                ? theme.colors.border
                : "transparent";
            const fg = isToday
              ? theme.colors.onPrimary
              : day
                ? theme.colors.text
                : theme.colors.textMuted;

            const content = (
              <>
                <AppText weight="extrabold" style={{ fontSize: 11, color: fg }}>
                  {shortLabel}
                </AppText>
                <View
                  style={{
                    marginTop: 5,
                    width: 16,
                    height: 16,
                    borderRadius: 8,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: day
                      ? isToday
                        ? "rgba(255,255,255,0.2)"
                        : theme.colors.primarySubtle
                      : "transparent",
                  }}
                >
                  {day ? (
                    <Dumbbell
                      size={11}
                      color={isToday ? theme.colors.onPrimary : theme.colors.brandInk}
                      strokeWidth={2.4}
                    />
                  ) : (
                    <AppText style={{ fontSize: 10, color: fg }}>•</AppText>
                  )}
                </View>
                <AppText
                  weight="bold"
                  style={{
                    fontSize: 8,
                    marginTop: 2,
                    color: fg,
                    opacity: isToday ? 1 : 0,
                  }}
                >
                  امروز
                </AppText>
              </>
            );

            const chipStyle = {
              flex: 1,
              alignItems: "center" as const,
              justifyContent: "center" as const,
              paddingVertical: 8,
              paddingHorizontal: 2,
              borderRadius: theme.radius.md,
              borderWidth: 1,
              backgroundColor,
              borderColor,
            };

            if (!day) {
              return (
                <View
                  key={weekday}
                  accessibilityLabel={`${weekdayNameFa(weekday)} — روز استراحت`}
                  style={chipStyle}
                >
                  {content}
                </View>
              );
            }
            return (
              <Pressable
                key={weekday}
                accessibilityRole="button"
                accessibilityLabel={`${weekdayNameFa(weekday)} — ${day.name}`}
                onPress={() => router.push(`/workout/${day.id}?date=${dateIso}` as never)}
                style={chipStyle}
              >
                {content}
              </Pressable>
            );
          })}
        </View>
      )}

      {mode === "FLEXIBLE" && (
        <View style={{ gap: 8 }}>
          <View accessibilityLabel="جلسه‌های برنامه آزاد" style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {planDays.map((day) => {
              const occurrence = occurrences.find((item) => item.day.id === day.id);
              // Same rule as the server, but against the phone's calendar day
              // (the API runs on UTC and lags a Tehran evening by hours).
              const suggested =
                day.weekday !== null &&
                day.weekday !== undefined &&
                day.weekday === isoWeekday(todayIso);
              const completedToday = occurrence?.status === "COMPLETED";
              const timing =
                day.weekday !== null && day.weekday !== undefined
                  ? weekdayNameFa(day.weekday)
                  : null;
              return (
                <Pressable
                  key={day.id}
                  accessibilityRole="button"
                  accessibilityLabel={`${day.name}${suggested ? " — پیشنهاد امروز" : ""}`}
                  onPress={() => router.push(`/workout/${day.id}` as never)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 6,
                    paddingHorizontal: 12,
                    paddingVertical: 8,
                    borderRadius: theme.radius.md,
                    borderWidth: 1,
                    borderColor: suggested ? theme.colors.primary : theme.colors.border,
                    backgroundColor: suggested ? theme.colors.primarySubtle : theme.colors.surfaceSubtle,
                  }}
                >
                  {completedToday ? (
                    <Check size={14} color={theme.colors.success} strokeWidth={2.4} />
                  ) : (
                    <Dumbbell
                      size={14}
                      color={suggested ? theme.colors.brandInk : theme.colors.textMuted}
                      strokeWidth={2.2}
                    />
                  )}
                  <AppText variant="caption" weight="bold">
                    {day.name}
                  </AppText>
                  {timing ? (
                    <AppText variant="overline" tone="secondary">
                      {timing}
                    </AppText>
                  ) : null}
                  {suggested ? (
                    <AppText variant="overline" weight="bold" tone="brand">
                      پیشنهاد امروز
                    </AppText>
                  ) : null}
                </Pressable>
              );
            })}
          </View>
          <AppText variant="caption" tone="secondary">
            برنامه آزاد است — هر جلسه را هر وقت آماده‌ای انجام بده؛ هر روز را می‌توانی بارها تکرار کنی.
          </AppText>
        </View>
      )}
    </View>
  );
}
