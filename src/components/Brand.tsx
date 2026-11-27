import { View } from "react-native";
import { Path, Rect, Svg } from "react-native-svg";

import { AppText } from "@/components/ui/text";
import { useTheme } from "@/theme";

/**
 * Brand lockup.
 *
 * The canonical Bashgino mark — a white barbell on the brand-red tile — and the
 * wordmark, the same relationship the web header uses. `inverse` renders the
 * wordmark for photographic or dark panels without inventing a second logo.
 */
export function Brand({
  size = 44,
  showWordmark = true,
  inverse = false,
  tagline,
}: {
  size?: number;
  showWordmark?: boolean;
  inverse?: boolean;
  tagline?: string;
}) {
  const theme = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
      <Svg width={size} height={size} viewBox="0 0 32 32">
        <Rect width={32} height={32} rx={9} fill="#B91C1C" />
        <Path
          d="M9 11v10M23 11v10M5.5 13.5v5M26.5 13.5v5M9 16h14"
          stroke="#FFFFFF"
          strokeWidth={2.4}
          strokeLinecap="round"
          fill="none"
        />
      </Svg>
      {showWordmark ? (
        <View style={{ gap: 1 }}>
          <AppText variant="title" weight="extrabold" style={{ color: inverse ? theme.colors.inverseText : theme.colors.text }}>
            باشگینو
          </AppText>
          {tagline ? (
            <AppText variant="overline" style={{ color: inverse ? theme.colors.inverseMuted : theme.colors.textMuted }}>
              {tagline}
            </AppText>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}
