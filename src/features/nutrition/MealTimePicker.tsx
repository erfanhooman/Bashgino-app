import { useState } from "react";
import { View } from "react-native";
import { Minus, Plus } from "lucide-react-native";

import { normalizeMealTime, toPersianDigits } from "@bashgino/domain";

import { Button, IconButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/overlay";
import { AppText } from "@/components/ui/text";
import { useTheme } from "@/theme";

function parseParts(value: string): { hour: number; minute: number } {
  const normalized = normalizeMealTime(value);
  const match = normalized.match(/^(\d{2}):(\d{2})$/);
  if (match) return { hour: Number(match[1]), minute: Number(match[2]) };
  return { hour: 8, minute: 0 };
}

function Stepper({
  label,
  value,
  min,
  max,
  step,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (next: number) => void;
}) {
  const theme = useTheme();
  const dec = () => onChange(value - step < min ? max - ((min - (value - step) - 1) % (max - min + 1)) : value - step);
  const inc = () => onChange(value + step > max ? min + ((value + step - max - 1) % (max - min + 1)) : value + step);
  return (
    <View style={{ flex: 1, alignItems: "center", gap: theme.spacing.sm }}>
      <AppText variant="caption" weight="semibold" tone="secondary">
        {label}
      </AppText>
      <IconButton
        icon={Plus}
        label={`افزایش ${label} (فعلی ${toPersianDigits(value)})`}
        onPress={inc}
      />
      <AppText variant="display" weight="extrabold" numeric>
        {toPersianDigits(String(value).padStart(2, "0"))}
      </AppText>
      <IconButton icon={Minus} label={`کاهش ${label} (فعلی ${toPersianDigits(value)})`} onPress={dec} />
    </View>
  );
}

/**
 * Accessible meal-time picker (the phone's equivalent of the web's native
 * time input). Hour/minute steppers wrap around, values render in Persian
 * digits, and confirming writes canonical `HH:MM` so the API contract and
 * round-trip are unchanged.
 */
export function MealTimePicker({
  open,
  initial,
  onConfirm,
  onClear,
  onClose,
}: {
  open: boolean;
  initial: string;
  onConfirm: (value: string) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const theme = useTheme();
  // Re-seed the steppers from the draft every time the sheet opens. This is
  // the render-phase "adjust state when props change" pattern (not an effect),
  // so opening the picker never shows the previous meal's time.
  const [session, setSession] = useState({ open: false, hour: 8, minute: 0 });
  if (open !== session.open) {
    const parts = parseParts(initial);
    setSession({ open, hour: parts.hour, minute: parts.minute });
  }
  const { hour, minute } = session;
  const setHour = (nextHour: number) =>
    setSession((current) => ({ ...current, hour: nextHour }));
  const setMinute = (nextMinute: number) =>
    setSession((current) => ({ ...current, minute: nextMinute }));

  return (
    <Sheet
      visible={open}
      onClose={onClose}
      title="زمان وعده"
      description="ساعت وعده را انتخاب کنید؛ با ذخیره برنامه ثبت می‌شود."
      footer={
        <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
          <View style={{ flex: 1 }}>
            <Button label="پاک کردن" variant="ghost" fullWidth onPress={onClear} />
          </View>
          <View style={{ flex: 2 }}>
            <Button
              label="تأیید زمان"
              fullWidth
              onPress={() =>
                onConfirm(`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`)
              }
            />
          </View>
        </View>
      }
    >
      <View style={{ flexDirection: "row", gap: theme.spacing.md, justifyContent: "center" }}>
        <Stepper label="ساعت" value={hour} min={0} max={23} step={1} onChange={setHour} />
        <AppText variant="display" weight="extrabold" tone="muted" style={{ alignSelf: "center" }}>
          :
        </AppText>
        <Stepper label="دقیقه" value={minute} min={0} max={59} step={5} onChange={setMinute} />
      </View>
    </Sheet>
  );
}
