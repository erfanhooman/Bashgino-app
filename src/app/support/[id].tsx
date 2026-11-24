import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowRight, Lock, Send } from "lucide-react-native";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button, IconButton } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Dialog, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, Divider } from "@/components/ui/surface";
import { AppText, PageTitle } from "@/components/ui/text";
import { ApiError } from "@/services/api/client";
import * as api from "@/services/api/endpoints";
import { useTheme } from "@/theme";
import { formatJalaliDate, toPersianDigits } from "@bashgino/domain";
import type { SupportTicketStatus } from "@bashgino/types";

const STATUS_MAP: Record<SupportTicketStatus, { label: string; tone: "primary" | "warning" | "success" | "neutral" }> = {
  OPEN: { label: "در انتظار پاسخ", tone: "warning" },
  IN_PROGRESS: { label: "در حال بررسی", tone: "primary" },
  WAITING_ON_USER: { label: "پاسخ کاربر", tone: "primary" },
  RESOLVED: { label: "حل‌شده", tone: "success" },
  CLOSED: { label: "بسته‌شده", tone: "neutral" },
};

export default function SupportDetailScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const queryClient = useQueryClient();
  const { show } = useSnackbar();
  const params = useLocalSearchParams<{ id: string }>();
  const ticketId = params.id;
  const scrollViewRef = useRef<any>(null);

  const [replyText, setReplyText] = useState("");
  const [replyError, setReplyError] = useState<string | null>(null);
  const [closeConfirmOpen, setCloseConfirmOpen] = useState(false);

  const query = useQuery({
    queryKey: ["support-ticket", ticketId],
    queryFn: () => api.getSupportTicket(ticketId),
    enabled: Boolean(ticketId),
    refetchInterval: 15_000,
  });

  const ticket = query.data;
  const isClosed = ticket?.status === "CLOSED" || ticket?.status === "RESOLVED";

  const sendReply = useMutation({
    mutationFn: () => {
      if (!replyText.trim()) throw new Error("متن پاسخ را وارد کنید.");
      return api.replySupportTicket(ticketId, replyText.trim());
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["support-ticket", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["support-tickets"] });
      setReplyText("");
      setReplyError(null);
      show("پاسخ شما ارسال شد.", "success");
      setTimeout(() => scrollViewRef.current?.scrollToEnd({ animated: true }), 200);
    },
    onError: (err) => {
      setReplyError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "خطا در ارسال پاسخ.");
    },
  });

  const closeTicket = useMutation({
    mutationFn: () => api.closeSupportTicket(ticketId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["support-ticket", ticketId] });
      void queryClient.invalidateQueries({ queryKey: ["support-tickets"] });
      setCloseConfirmOpen(false);
      show("تیکت با موفقیت بسته شد.", "success");
    },
    onError: (err) => {
      show(err instanceof ApiError ? err.message : "خطا در بستن تیکت.", "error");
    },
  });

  if (query.isLoading) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.bg, padding: theme.spacing.lg }}>
        <SkeletonCard rows={6} />
      </View>
    );
  }

  if (query.isError || !ticket) {
    return (
      <View style={{ flex: 1, backgroundColor: theme.colors.bg, padding: theme.spacing.lg, justifyContent: "center", gap: 12 }}>
        <ErrorState message="جزئیات تیکت بارگذاری نشد." onRetry={() => void query.refetch()} />
        <Button label="بازگشت" variant="secondary" onPress={() => router.back()} />
      </View>
    );
  }

  const statusConfig = STATUS_MAP[ticket.status] ?? { label: ticket.status, tone: "neutral" };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <View
        style={{
          paddingTop: insets.top + 6,
          paddingBottom: 10,
          paddingHorizontal: theme.spacing.md,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          borderBottomWidth: 1,
          borderBottomColor: theme.colors.border,
          backgroundColor: theme.colors.surface,
        }}
      >
        <Button
          label="بازگشت"
          variant="ghost"
          size="sm"
          icon={ArrowRight}
          iconPosition="start"
          onPress={() => router.back()}
        />
        {!isClosed ? (
          <Button
            label="بستن تیکت"
            variant="outline"
            size="sm"
            icon={Lock}
            onPress={() => setCloseConfirmOpen(true)}
          />
        ) : (
          <Badge label="تیکت بسته شده" tone="neutral" />
        )}
      </View>

      <ScrollView
        ref={scrollViewRef}
        contentContainerStyle={{
          padding: theme.spacing.lg,
          gap: theme.spacing.md,
        }}
        showsVerticalScrollIndicator={false}
      >
        {/* Ticket Header Card */}
        <Card style={{ gap: 8 }}>
          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <PageTitle style={{ fontSize: 18, flex: 1 }}>{ticket.subject}</PageTitle>
            <Badge label={statusConfig.label} tone={statusConfig.tone} />
          </View>
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <AppText variant="caption" tone="muted">
              شماره پیگیری: {toPersianDigits(ticket.ticket_number || ticket.id.slice(0, 6))}
            </AppText>
            <AppText variant="caption" tone="muted">
              · {formatJalaliDate(ticket.created_at, { format: "medium", showTime: true })}
            </AppText>
          </View>
        </Card>

        <Divider />

        {/* Message Thread */}
        <View style={{ gap: theme.spacing.sm }}>
          {ticket.messages.map((msg) => {
            const isUser = msg.sender_type === "USER";
            return (
              <View
                key={msg.id}
                style={{
                  alignSelf: isUser ? "flex-start" : "flex-end",
                  maxWidth: "88%",
                  padding: theme.spacing.md,
                  borderRadius: theme.radius.md,
                  backgroundColor: isUser ? theme.colors.primarySubtle : theme.colors.surfaceSubtle,
                  borderWidth: 1,
                  borderColor: isUser ? theme.colors.selected : theme.colors.border,
                  gap: 4,
                }}
              >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                  <AppText variant="caption" weight="bold" tone={isUser ? "brand" : "primary"}>
                    {isUser ? "شما" : msg.sender_name || "پشتیبانی باشگینو"}
                  </AppText>
                  <AppText variant="overline" tone="muted">
                    {formatJalaliDate(msg.created_at, { format: "medium", showTime: true })}
                  </AppText>
                </View>
                <AppText variant="body" tone="secondary" style={{ lineHeight: 22 }}>
                  {msg.body}
                </AppText>
              </View>
            );
          })}
        </View>
      </ScrollView>

      {/* Reply Input Bar */}
      {!isClosed ? (
        <View
          style={{
            padding: theme.spacing.md,
            paddingBottom: insets.bottom + theme.spacing.sm,
            backgroundColor: theme.colors.surface,
            borderTopWidth: 1,
            borderTopColor: theme.colors.border,
            gap: 8,
          }}
        >
          <FieldError message={replyError} />
          <View style={{ flexDirection: "row", alignItems: "flex-end", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Input
                placeholder="پاسخ خود را بنویسید…"
                value={replyText}
                onChangeText={setReplyText}
                multiline
                numberOfLines={2}
              />
            </View>
            <IconButton
              icon={Send}
              label="ارسال پاسخ"
              disabled={sendReply.isPending || !replyText.trim()}
              onPress={() => sendReply.mutate()}
            />
          </View>
        </View>
      ) : (
        <View
          style={{
            padding: theme.spacing.md,
            paddingBottom: insets.bottom + theme.spacing.sm,
            backgroundColor: theme.colors.surfaceSubtle,
            alignItems: "center",
          }}
        >
          <AppText variant="caption" tone="muted">
            این تیکت بسته‌شده است. برای طرح موضوع جدید تیکت تازه‌ای ایجاد کنید.
          </AppText>
        </View>
      )}

      <Dialog
        visible={closeConfirmOpen}
        title="بستن تیکت"
        message="آیا مشکل شما برطرف شده و مایل به بستن این تیکت هستید؟"
        confirmLabel="بستن تیکت"
        onCancel={() => setCloseConfirmOpen(false)}
        onConfirm={() => closeTicket.mutate()}
      />
    </KeyboardAvoidingView>
  );
}
