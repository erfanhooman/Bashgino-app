import { View } from "react-native";

import { useOnlineStatus } from "@/hooks/useOnlineStatus";
import { Badge, Card } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import {
  OFFLINE_BADGE,
  OFFLINE_PACK_SOURCE,
  OFFLINE_PACK_STALE_MESSAGE,
  ONLINE_BADGE,
} from "@/services/offline/copy";
import type { OfflinePackDocument } from "@/services/offline/pack";
import { useTheme } from "@/theme";
import { formatJalaliDate } from "@bashgino/domain";

/**
 * Connectivity + pack freshness, in one line.
 *
 * The badge is always present so a trainee can tell at a glance whether the
 * screen is live or reading the phone's copy; the last-sync timestamp is the
 * Jalali date + clock, because "yesterday evening" is not a useful answer in a
 * gym. The stale banner appears only when the snapshot itself is old (24 h) or
 * was built for a previous day.
 */
export function OfflineStatusLine({
  pack,
  stale = false,
  usingPack = false,
}: {
  pack: OfflinePackDocument | null;
  stale?: boolean;
  usingPack?: boolean;
}) {
  const theme = useTheme();
  const online = useOnlineStatus();

  return (
    <View style={{ gap: theme.spacing.sm }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        <Badge
          label={online ? ONLINE_BADGE : OFFLINE_BADGE}
          tone={online ? "success" : "warning"}
        />
        {pack ? (
          <>
            {usingPack || !online ? (
              <AppText variant="caption" tone="muted">
                {OFFLINE_PACK_SOURCE}
              </AppText>
            ) : null}
            <AppText variant="caption" tone="secondary">
              آخرین همگام‌سازی:{" "}
              {formatJalaliDate(pack.fetchedAt, { showTime: true })}
            </AppText>
          </>
        ) : null}
      </View>

      {pack && stale ? (
        <Card variant="subtle" style={{ gap: 4 }}>
          <AppText variant="caption" tone="warning">
            {OFFLINE_PACK_STALE_MESSAGE}
          </AppText>
        </Card>
      ) : null}
    </View>
  );
}
