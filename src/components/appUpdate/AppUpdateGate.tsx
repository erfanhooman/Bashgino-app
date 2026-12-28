/**
 * App update gate (ADR-020).
 *
 * Wraps the root navigator:
 * - `blocked` → the blocking update screen is rendered *instead of* the
 *   navigator (no tabs, no auth flow — nothing behind the message works while
 *   the API refuses this build);
 * - `available` → a dismissible banner over the app (once per `versionCode`);
 * - `ok` / no policy → the app renders normally.
 *
 * The check runs at boot and on every foreground, so a policy flip on the
 * server reaches an idle install without a release.
 */
import { Download, RefreshCw, X } from "lucide-react-native";
import { useEffect, type ReactNode } from "react";
import { AppState, Pressable, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import {
  DEFAULT_MESSAGES,
  DEFAULT_STORE_LINKS,
  type AppConfig,
  type StoreLinks,
} from "@/services/appUpdate/policy";
import { openUpdateChannel } from "@/services/appUpdate/service";
import { installedAppVersion } from "@/services/appUpdate/version";
import { useAppUpdate } from "@/store/appUpdate";
import { useTheme } from "@/theme";

function linksOf(config: AppConfig | null): StoreLinks {
  return config?.storeLinks ?? DEFAULT_STORE_LINKS;
}

export function UpdateRequiredScreen({
  config,
  onRetry,
}: {
  config: AppConfig | null;
  onRetry: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const installed = installedAppVersion();
  const policy = config?.policy ?? null;
  const links = linksOf(config);
  const message = policy?.messageFa || DEFAULT_MESSAGES.fa;

  return (
    <View
      testID="update-required-screen"
      style={{
        flex: 1,
        backgroundColor: theme.colors.bg,
        paddingTop: insets.top + theme.spacing["2xl"],
        paddingBottom: insets.bottom + theme.spacing.xl,
        paddingHorizontal: theme.spacing.lg,
        gap: theme.spacing.lg,
      }}
    >
      <Brand tagline="نسخه اندروید" />

      <Card style={{ gap: 10 }}>
        <AppText variant="title">به‌روزرسانی ضروری است</AppText>
        <AppText variant="body" tone="secondary">
          {message}
        </AppText>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          <AppText variant="caption" tone="muted" numeric>
            نسخه فعلی: {installed.version || "—"}
          </AppText>
          {policy?.minSupportedVersion ? (
            <AppText variant="caption" tone="muted" numeric>
              · کمترین نسخه پشتیبانی‌شده: {policy.minSupportedVersion}
            </AppText>
          ) : null}
        </View>
      </Card>

      <View style={{ gap: 8 }}>
        <Button
          label="دریافت نسخه جدید"
          icon={Download}
          size="lg"
          fullWidth
          onPress={() => void openUpdateChannel("download", links)}
        />
        <View style={{ flexDirection: "row", gap: 8 }}>
          <Button
            label="کافه‌بازار"
            variant="secondary"
            onPress={() => void openUpdateChannel("bazaar", links)}
            style={{ flex: 1 }}
          />
          <Button
            label="مایکت"
            variant="secondary"
            onPress={() => void openUpdateChannel("myket", links)}
            style={{ flex: 1 }}
          />
        </View>
      </View>

      <Button label="بررسی مجدد" variant="ghost" icon={RefreshCw} onPress={onRetry} />
    </View>
  );
}

export function UpdateAvailableBanner({
  config,
  onDismiss,
}: {
  config: AppConfig | null;
  onDismiss: () => void;
}) {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const links = linksOf(config);

  return (
    <View
      testID="update-available-banner"
      pointerEvents="box-none"
      style={{
        position: "absolute",
        start: theme.spacing.lg,
        end: theme.spacing.lg,
        // Above the tab bar (h-14 + safe area + toast gap), the same anchor the
        // Snackbar uses so the two never fight for the bottom edge.
        bottom: insets.bottom + 64,
      }}
    >
      <View
        style={{
          backgroundColor: theme.colors.inverseSurface,
          borderRadius: theme.radius.md,
          paddingHorizontal: 14,
          paddingVertical: 10,
          flexDirection: "row",
          alignItems: "center",
          gap: 10,
          ...theme.shadows.raised,
        }}
      >
        <AppText variant="caption" style={{ flex: 1, color: theme.colors.inverseText }}>
          نسخه جدید باشگینو موجود است
        </AppText>
        <Button
          label="به‌روزرسانی"
          size="sm"
          onPress={() => void openUpdateChannel("download", links)}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="بستن اعلان به‌روزرسانی"
          hitSlop={10}
          onPress={onDismiss}
          style={{ width: 28, height: 28, alignItems: "center", justifyContent: "center" }}
        >
          <X size={16} color={theme.colors.inverseMuted} strokeWidth={2} />
        </Pressable>
      </View>
    </View>
  );
}

export function AppUpdateGate({ children }: { children: ReactNode }) {
  const theme = useTheme();
  const status = useAppUpdate((state) => state.status);
  const config = useAppUpdate((state) => state.config);
  const dismissed = useAppUpdate((state) => state.dismissed);
  const refresh = useAppUpdate((state) => state.refresh);
  const dismiss = useAppUpdate((state) => state.dismiss);

  useEffect(() => {
    void refresh();
    // The policy is cheap and cached: re-check whenever the app comes back to
    // the foreground so an install left open overnight sees a policy flip.
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void refresh();
    });
    return () => subscription.remove();
  }, [refresh]);

  if (status === "blocked") {
    return <UpdateRequiredScreen config={config} onRetry={() => void refresh()} />;
  }

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <View style={{ flex: 1 }}>{children}</View>
      {status === "available" && !dismissed ? (
        <UpdateAvailableBanner config={config} onDismiss={() => void dismiss()} />
      ) : null}
    </View>
  );
}
