/**
 * Manual-duration field (card #51), shared by the runner's finish card and the
 * history sheet.
 *
 * Gym-floor ergonomics: a numeric field for the exact number, plus a −/+ 5-
 * minute stepper for one-handed entry with sweaty fingers, plus an explicit
 * "خودکار" reset. Empty is a real state, not zero: it removes
 * `duration_minutes` from the payload and lets the server derive the length.
 */
import { Minus, Plus } from "lucide-react-native";
import { Pressable, View } from "react-native";

import { IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { AppText } from "@/components/ui/text";
import {
  MANUAL_DURATION_STEP,
  manualDurationError,
  parseManualDurationInput,
  stepManualDuration,
  type ManualDuration,
} from "@/features/workout/manualDuration";
import { toPersianDigits } from "@bashgino/domain";

export function DurationField({
  value,
  onChange,
  /** What the stopwatch elapsed would round to; only used for the hint. */
  autoMinutes = null,
  testID = "duration-minutes-input",
}: {
  value: ManualDuration;
  onChange: (value: ManualDuration) => void;
  autoMinutes?: number | null;
  testID?: string;
}) {
  const error = manualDurationError(value);
  const autoLabel =
    typeof autoMinutes === "number" && autoMinutes > 0 ? Math.round(autoMinutes) : null;

  const hint =
    value === null
      ? autoLabel
        ? `خودکار: حدود ${toPersianDigits(autoLabel)} دقیقه از زمان شروع جلسه`
        : "خالی بگذارید تا مدت از زمان شروع و پایان جلسه محاسبه شود."
      : "این مقدار دستی ثبت می‌شود؛ «خودکار» آن را به محاسبه از زمان جلسه برمی‌گرداند.";

  return (
    <View style={{ gap: 8 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <AppText variant="body" weight="medium">
          مدت جلسه (دقیقه)
        </AppText>
        {value !== null ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="محاسبه خودکار مدت جلسه"
            hitSlop={8}
            onPress={() => onChange(null)}
          >
            <AppText variant="caption" weight="semibold" tone="brand">
              خودکار
            </AppText>
          </Pressable>
        ) : null}
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <IconButton
          icon={Minus}
          label="کاهش مدت جلسه"
          onPress={() => onChange(stepManualDuration(value, -1, MANUAL_DURATION_STEP))}
        />
        <View style={{ flex: 1 }}>
          <Input
            value={value === null ? "" : String(value)}
            onChangeText={(text) => onChange(parseManualDurationInput(text))}
            keyboardType="number-pad"
            inputMode="numeric"
            numeric
            // Empty is "auto", not 0: the placeholder is the same em-dash the
            // history uses for an unknown length, and a Persian word would
            // look wrong in a left-aligned numeric field.
            placeholder="—"
            error={error}
            testID={testID}
            accessibilityLabel="مدت جلسه به دقیقه"
            maxLength={4}
          />
        </View>
        <IconButton
          icon={Plus}
          label="افزایش مدت جلسه"
          onPress={() => onChange(stepManualDuration(value, 1, MANUAL_DURATION_STEP))}
        />
      </View>

      {error ? null : (
        <AppText variant="caption" tone="muted">
          {hint}
        </AppText>
      )}
    </View>
  );
}
