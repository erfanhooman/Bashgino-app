import { useMutation } from "@tanstack/react-query";
import { useLocales } from "expo-localization";
import { router } from "expo-router";
import {
  Bell,
  BellOff,
  CalendarDays,
  Camera,
  CheckCheck,
  ChevronLeft,
  CreditCard,
  Dumbbell,
  MessageSquare,
  ShieldCheck,
} from "lucide-react-native";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Card, EmptyState } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { notificationCopyFor } from "@/features/notifications/copy";
import { useNotificationsFeed, useUnreadCount } from "@/hooks/queries";
import * as api from "@/services/api/endpoints";
import { openNotificationTarget } from "@/services/notifications/link";
import { mapTargetRoute } from "@/services/notifications/routes";
import { qk, queryClient } from "@/services/query";
import { usePushStore } from "@/store/push";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import { relativeDayLabel } from "@bashgino/domain";
import type { AppNotification, NotificationType } from "@bashgino/types";

/**
 * Notification inbox.
 *
 * Rows mark themselves read when tapped and follow their `target_route` through
 * the web→native map (the API stores web paths such as `/fa/workout/today`).
 * Everything here works without push permission: the only difference is the
 * quiet banner explaining that alerts are off on this phone.
 */
export default function NotificationsScreen() {
  const theme = useTheme();
  const orgId = useOrgId();
  const locales = useLocales();
  const copy = notificationCopyFor(locales[0]?.languageCode);

  const feed = useNotificationsFeed(orgId);
  const unreadQuery = useUnreadCount(orgId);
  const pushStatus = usePushStore((state) => state.status);

  const items = feed.data?.pages?.flatMap((page) => page.results ?? []) ?? [];

  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.notifications(orgId) });
    void queryClient.invalidateQueries({ queryKey: qk.unread(orgId) });
  };

  const markRead = useMutation({
    mutationFn: (id: string) => api.markNotificationRead(orgId, id),
    onSuccess: invalidate,
  });

  const markAll = useMutation({
    mutationFn: () => api.markAllNotificationsRead(orgId),
    onSuccess: invalidate,
  });

  // The server's unread count is authoritative across all pages; the local
  // count only covers what has been fetched so far.
  const unread =
    unreadQuery.data?.unread_count ?? items.filter((item) => !item.is_read).length;

  const iconFor = (type: NotificationType) => {
    const color = theme.colors.brandInk;
    const size = 18;
    switch (type) {
      case "NEW_PLAN":
      case "PLAN_UPDATE":
        return <CalendarDays size={size} color={color} strokeWidth={1.8} />;
      case "COACH_FEEDBACK":
        return <Camera size={size} color={color} strokeWidth={1.8} />;
      case "WORKOUT_COMPLETED":
        return <Dumbbell size={size} color={color} strokeWidth={1.8} />;
      case "SUBSCRIPTION_STATUS":
        return <CreditCard size={size} color={color} strokeWidth={1.8} />;
      case "SECURITY":
        return <ShieldCheck size={size} color={color} strokeWidth={1.8} />;
      case "SUPPORT_REPLY":
      case "SUPPORT_CUSTOMER_REPLY":
      case "SUPPORT_TICKET_NEW":
        return <MessageSquare size={size} color={color} strokeWidth={1.8} />;
      default:
        return <Bell size={size} color={color} strokeWidth={1.8} />;
    }
  };

  const openRow = (item: AppNotification) => {
    if (!item.is_read) markRead.mutate(item.id);
    openNotificationTarget(item.target_route);
  };

  return (
    <AppScreen
      showHeader={false}
      refreshing={feed.isRefetching && !feed.isFetchingNextPage}
      onRefresh={() => void feed.refetch()}
      contentContainerStyle={{ gap: theme.spacing.md }}
    >
      <Button
        label={copy.back}
        variant="ghost"
        size="sm"
        onPress={() => router.back()}
        style={{ alignSelf: "flex-start" }}
      />

      <View style={{ gap: 6 }}>
        <AppText variant="display" weight="extrabold">
          {copy.title}
        </AppText>
        <AppText variant="caption" tone="muted">
          {copy.subtitle}
        </AppText>
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            marginTop: 2,
          }}
        >
          <AppText variant="caption" tone="secondary">
            {unread > 0 ? copy.unreadCount(unread) : copy.allRead}
          </AppText>
          {unread > 0 ? (
            <Button
              label={copy.markAll}
              size="sm"
              variant="secondary"
              icon={CheckCheck}
              loading={markAll.isPending}
              onPress={() => markAll.mutate()}
            />
          ) : null}
        </View>
      </View>

      {pushStatus === "denied" ? (
        <Card
          style={{
            gap: 6,
            backgroundColor: theme.colors.warningSubtle,
            borderColor: theme.colors.warningBorder,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <BellOff size={18} color={theme.colors.warning} strokeWidth={1.9} />
            <AppText variant="body" weight="semibold" style={{ flex: 1 }}>
              {copy.pushDeniedTitle}
            </AppText>
          </View>
          <AppText variant="caption" tone="secondary">
            {copy.pushDeniedBody}
          </AppText>
        </Card>
      ) : null}

      {feed.isLoading ? (
        <SkeletonCard rows={4} />
      ) : feed.isError ? (
        <ErrorState message={copy.error} onRetry={() => void feed.refetch()} />
      ) : items.length === 0 ? (
        <EmptyState
          title={copy.emptyTitle}
          description={copy.emptyDescription}
          icon={<Bell size={24} color={theme.colors.brandInk} strokeWidth={1.8} />}
        />
      ) : (
        items.map((item) => {
          const hasTarget = Boolean(mapTargetRoute(item.target_route));
          return (
            <Card
              key={item.id}
              padded={false}
              onPress={() => openRow(item)}
              accessibilityState={{ selected: !item.is_read }}
              style={{
                padding: theme.spacing.md,
                gap: 8,
                borderColor: item.is_read ? theme.colors.border : theme.colors.selected,
                backgroundColor: item.is_read
                  ? theme.colors.surface
                  : theme.colors.primarySubtle,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 10 }}>
                <View
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: theme.radius.md,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: item.is_read
                      ? theme.colors.surfaceSubtle
                      : theme.colors.surface,
                  }}
                >
                  {iconFor(item.notification_type)}
                </View>

                <View style={{ flex: 1, gap: 4 }}>
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    <AppText
                      variant="body"
                      weight="semibold"
                      numberOfLines={1}
                      style={{ flex: 1 }}
                    >
                      {item.title}
                    </AppText>
                    <AppText variant="overline" tone="muted">
                      {relativeDayLabel(item.created_at)}
                    </AppText>
                  </View>
                  <AppText variant="caption" tone="secondary">
                    {item.message}
                  </AppText>

                  {hasTarget ? (
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 4,
                        marginTop: 2,
                      }}
                    >
                      <AppText
                        variant="caption"
                        weight="semibold"
                        style={{ color: theme.colors.brandInk }}
                      >
                        {copy.details}
                      </AppText>
                      <ChevronLeft
                        size={13}
                        color={theme.colors.brandInk}
                        strokeWidth={2}
                      />
                    </View>
                  ) : null}
                </View>

                {!item.is_read ? (
                  <View
                    accessibilityLabel={copy.unreadCount(1)}
                    style={{
                      width: 8,
                      height: 8,
                      borderRadius: 4,
                      backgroundColor: theme.colors.primary,
                      marginTop: 6,
                    }}
                  />
                ) : null}
              </View>
            </Card>
          );
        })
      )}

      {feed.hasNextPage ? (
        <Button
          label={feed.isFetchingNextPage ? copy.loadingMore : copy.loadMore}
          variant="secondary"
          loading={feed.isFetchingNextPage}
          onPress={() => void feed.fetchNextPage()}
        />
      ) : null}
    </AppScreen>
  );
}
