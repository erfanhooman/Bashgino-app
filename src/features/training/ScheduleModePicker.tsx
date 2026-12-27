import { View } from "react-native";

import { SCHEDULE_MODES, type ScheduleMode } from "@bashgino/domain";

import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { useTheme } from "@/theme";

/**
 * Calendar mode for a training plan (web parity, card #162).
 *
 * Two modes only: WEEKLY pins each day to a weekday (repeating forever) and
 * FLEXIBLE leaves days dateless/free so the athlete can pick any session any
 * time. There is no specific-date mode.
 */
export function ScheduleModePicker({
  value,
  onChange,
  disabled,
}: {
  value: ScheduleMode;
  onChange: (mode: ScheduleMode) => void;
  disabled?: boolean;
}) {
  const theme = useTheme();
  const hint = SCHEDULE_MODES.find((mode) => mode.value === value)?.hint;

  return (
    <Card style={{ gap: theme.spacing.sm }} testID="plan-schedule-mode">
      <AppText variant="caption" weight="semibold" tone="secondary">
        نوع زمان‌بندی
      </AppText>
      <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
        {SCHEDULE_MODES.map((mode) => (
          <Button
            key={mode.value}
            label={mode.label}
            size="sm"
            variant={value === mode.value ? "primary" : "secondary"}
            disabled={disabled}
            onPress={() => onChange(mode.value)}
          />
        ))}
      </View>
      {hint ? (
        <AppText variant="caption" tone="muted">
          {hint}
        </AppText>
      ) : null}
    </Card>
  );
}
