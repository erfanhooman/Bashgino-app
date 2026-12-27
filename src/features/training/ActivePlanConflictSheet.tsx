import { AlertTriangle } from "lucide-react-native";
import { View } from "react-native";

import { Sheet } from "@/components/ui/overlay";
import { AppText } from "@/components/ui/text";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import { useTheme } from "@/theme";

/**
 * Card #168 — one ACTIVE plan per trainee.
 *
 * The API answers 409 ACTIVE_PLAN_EXISTS with the conflicting trainees; this
 * sheet lists them and only on confirmation resends with `confirm_supersede`
 * (the previous active plan becomes SUPERSEDED, history kept).
 */
export interface ActivePlanConflict {
  client_profile_id: string;
  client_name: string;
  plan_id: string;
  plan_name: string;
}

interface ActivePlanConflictSheetProps {
  visible: boolean;
  conflicts: ActivePlanConflict[];
  busy?: boolean;
  onConfirm: () => void;
  onClose: () => void;
}

export function conflictListFromError(error: unknown): ActivePlanConflict[] {
  const fieldErrors = (
    error as { fieldErrors?: Record<string, unknown> } | null | undefined
  )?.fieldErrors;
  const raw = fieldErrors?.conflicts;
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is ActivePlanConflict =>
      Boolean(item) &&
      typeof item === "object" &&
      typeof (item as ActivePlanConflict).client_profile_id === "string",
  );
}

export default function ActivePlanConflictSheet({
  visible,
  conflicts,
  busy = false,
  onConfirm,
  onClose,
}: ActivePlanConflictSheetProps) {
  const theme = useTheme();
  if (!visible || conflicts.length === 0) return null;
  return (
    <Sheet
      visible={visible}
      onClose={() => {
        if (!busy) onClose();
      }}
      title="شاگرد برنامه فعال دارد"
      description="با افزودن برنامه جدید، برنامه فعال قبلی جایگزین می‌شود. ادامه می‌دهید؟"
      footer={
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button
            label="انصراف"
            variant="secondary"
            style={{ flex: 1 }}
            disabled={busy}
            onPress={onClose}
          />
          <Button
            label="جایگزینی برنامه فعال"
            style={{ flex: 1 }}
            loading={busy}
            onPress={onConfirm}
          />
        </View>
      }
    >
      <View style={{ gap: 8 }}>
        {conflicts.map((conflict) => (
          <Card
            key={`${conflict.client_profile_id}-${conflict.plan_id}`}
            style={{
              gap: 4,
              borderColor: theme.colors.warningBorder,
              backgroundColor: theme.colors.warningSubtle,
            }}
          >
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <AlertTriangle size={14} color={theme.colors.warning} strokeWidth={2} />
              <AppText variant="body" weight="bold" style={{ flex: 1 }} numberOfLines={1}>
                {conflict.client_name}
              </AppText>
            </View>
            <AppText variant="caption" style={{ color: theme.colors.warning }} numberOfLines={1}>
              {conflict.plan_name}
            </AppText>
          </Card>
        ))}
      </View>
    </Sheet>
  );
}
