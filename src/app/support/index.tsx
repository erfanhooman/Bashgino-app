import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { router } from "expo-router";
import { ArrowRight, ChevronLeft, HelpCircle, MessageSquarePlus, Plus } from "lucide-react-native";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, EmptyState, MetaChip } from "@/components/ui/surface";
import { SegmentedTabs } from "@/components/ui/tabs";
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

export default function SupportListScreen() {
  const theme = useTheme();
  const queryClient = useQueryClient();
  const { show } = useSnackbar();

  const [filter, setFilter] = useState<"all" | "open" | "closed">("all");
  const [createOpen, setCreateOpen] = useState(false);
  const [subject, setSubject] = useState("");
  const [message, setMessage] = useState("");
  const [priority, setPriority] = useState<"NORMAL" | "HIGH" | "URGENT">("NORMAL");
  const [formError, setFormError] = useState<string | null>(null);

  const query = useQuery({
    queryKey: ["support-tickets"],
    queryFn: () => api.getSupportTickets(),
  });

  const tickets = useMemo(() => query.data ?? [], [query.data]);

  const filteredTickets = useMemo(() => {
    if (filter === "open") return tickets.filter((t) => t.status !== "CLOSED" && t.status !== "RESOLVED");
    if (filter === "closed") return tickets.filter((t) => t.status === "CLOSED" || t.status === "RESOLVED");
    return tickets;
  }, [tickets, filter]);

  const createTicket = useMutation({
    mutationFn: () => {
      if (!subject.trim()) throw new Error("موضوع تیکت را وارد کنید.");
      if (!message.trim()) throw new Error("متن پیام تیکت را وارد کنید.");
      return api.createSupportTicket({
        subject: subject.trim(),
        message: message.trim(),
        priority,
      });
    },
    onSuccess: (newTicket) => {
      void queryClient.invalidateQueries({ queryKey: ["support-tickets"] });
      setCreateOpen(false);
      setSubject("");
      setMessage("");
      setFormError(null);
      show("تیکت شما با موفقیت ثبت شد.", "success");
      router.push(`/support/${newTicket.id}` as never);
    },
    onError: (err) => {
      setFormError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "خطا در ثبت تیکت.");
    },
  });

  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      contentContainerStyle={{ gap: theme.spacing.lg }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Button
          label="بازگشت"
          variant="ghost"
          size="sm"
          icon={ArrowRight}
          iconPosition="start"
          onPress={() => router.back()}
        />
        <Button
          label="تیکت جدید"
          size="sm"
          icon={Plus}
          onPress={() => setCreateOpen(true)}
        />
      </View>

      <View style={{ gap: 4 }}>
        <PageTitle>پشتیبانی و تیکت‌ها</PageTitle>
        <AppText variant="caption" tone="secondary">
          سؤالات فنی، مالی و راهنمایی‌های سامانه باشگینو
        </AppText>
      </View>

      <SegmentedTabs
        value={filter}
        onChange={(val) => setFilter(val as any)}
        options={[
          { key: "all", label: "همه تیکت‌ها", count: tickets.length },
          { key: "open", label: "در حال پیگیری" },
          { key: "closed", label: "بسته‌شده" },
        ]}
      />

      {query.isLoading ? (
        <SkeletonCard rows={4} />
      ) : query.isError ? (
        <ErrorState message="تیکت‌ها بارگذاری نشد." onRetry={() => void query.refetch()} />
      ) : filteredTickets.length === 0 ? (
        <EmptyState
          title="تیکتی یافت نشد"
          description="در صورت بروز هرگونه مشکل می‌توانید با تیم پشتیبانی در ارتباط باشید."
          icon={<HelpCircle size={24} color={theme.colors.brandInk} strokeWidth={1.8} />}
          action={
            <Button
              label="ثبت اولین تیکت"
              icon={MessageSquarePlus}
              onPress={() => setCreateOpen(true)}
            />
          }
        />
      ) : (
        <View style={{ gap: theme.spacing.sm }}>
          {filteredTickets.map((ticket) => {
            const statusConfig = STATUS_MAP[ticket.status] ?? { label: ticket.status, tone: "neutral" };
            return (
              <Card
                key={ticket.id}
                padded={false}
                onPress={() => router.push(`/support/${ticket.id}` as never)}
                style={{ padding: theme.spacing.md, gap: 8 }}
              >
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <AppText variant="body" weight="bold" numberOfLines={1} style={{ flex: 1 }}>
                    {ticket.subject}
                  </AppText>
                  <Badge label={statusConfig.label} tone={statusConfig.tone} />
                </View>

                {ticket.last_message ? (
                  <AppText variant="caption" tone="secondary" numberOfLines={2}>
                    {ticket.last_message}
                  </AppText>
                ) : null}

                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <MetaChip label={`شماره: ${toPersianDigits(ticket.ticket_number || ticket.id.slice(0, 6))}`} />
                    <MetaChip label={formatJalaliDate(ticket.created_at, { format: "medium" })} />
                  </View>
                  <ChevronLeft size={16} color={theme.colors.textMuted} strokeWidth={2} />
                </View>
              </Card>
            );
          })}
        </View>
      )}

      {/* New Ticket Sheet */}
      <Sheet
        visible={createOpen}
        onClose={() => setCreateOpen(false)}
        title="ارسال تیکت جدید به پشتیبانی"
        footer={
          <Button
            label="ثبت و ارسال تیکت"
            fullWidth
            loading={createTicket.isPending}
            onPress={() => createTicket.mutate()}
          />
        }
      >
        <View style={{ gap: theme.spacing.md }}>
          <Input
            label="موضوع تیکت"
            placeholder="خلاصه مشکل یا درخواست شما"
            value={subject}
            onChangeText={setSubject}
            required
          />

          <View style={{ gap: 6 }}>
            <AppText variant="caption" weight="semibold" tone="secondary">
              اولویت
            </AppText>
            <SegmentedTabs
              value={priority}
              onChange={(val) => setPriority(val as any)}
              options={[
                { key: "NORMAL", label: "عادی" },
                { key: "HIGH", label: "مهم" },
                { key: "URGENT", label: "فوری" },
              ]}
            />
          </View>

          <Input
            label="شرح کامل درخواست"
            placeholder="جزئیات مشکل و بخش مربوطه را شرح دهید…"
            value={message}
            onChangeText={setMessage}
            multiline
            numberOfLines={5}
            required
          />

          <FieldError message={formError} />
        </View>
      </Sheet>
    </AppScreen>
  );
}
