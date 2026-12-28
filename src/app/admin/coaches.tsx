import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Clipboard from "expo-clipboard";
import { router } from "expo-router";
import { Ban, Copy, Plus, Search, Send, ShieldCheck, Trash2, UserCog, UserPlus } from "lucide-react-native";
import { useMemo, useState } from "react";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Dialog, Sheet, useSnackbar } from "@/components/ui/overlay";
import { Avatar, Badge, Card, EmptyState } from "@/components/ui/surface";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { useOrgCoaches } from "@/hooks/queries";
import { useRequireRole } from "@/hooks/useRequireRole";
import { ApiError } from "@/services/api/client";
import * as api from "@/services/api/endpoints";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import { formatJalaliDate, toAsciiDigits, toPersianDigits } from "@bashgino/domain";
import type { Invitation } from "@bashgino/types";

type MemberAction =
  | { kind: "revoke"; token: string }
  | { kind: "suspend" | "unsuspend" | "remove"; membershipId: string; name: string };

/** Coaching staff roster & invite management. */
export default function AdminCoachesScreen() {
  useRequireRole(["ORG_ADMIN"]);

  const theme = useTheme();
  const orgId = useOrgId();
  const queryClient = useQueryClient();
  const { show } = useSnackbar();
  const query = useOrgCoaches(orgId);
  const pendingInvitations = useQuery<Invitation[]>({
    queryKey: ["coach-invitations", orgId],
    queryFn: () =>
      orgId
        ? api.getInvitations(orgId, { role: "COACH", status: "PENDING" })
        : Promise.resolve([]),
    enabled: Boolean(orgId),
  });

  const [search, setSearch] = useState("");
  const [inviteOpen, setInviteOpen] = useState(false);
  const [invitePhone, setInvitePhone] = useState("");
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [resendingToken, setResendingToken] = useState<string | null>(null);
  const [confirmAction, setConfirmAction] = useState<MemberAction | null>(null);

  const rows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = query.data ?? [];
    if (!needle) return list;
    return list.filter(
      (coach) =>
        coach.full_name.toLowerCase().includes(needle) ||
        (coach.phone_number ?? "").includes(needle),
    );
  }, [query.data, search]);

  const pendingRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const list = pendingInvitations.data ?? [];
    if (!needle) return list;
    return list.filter(
      (inv) =>
        (inv.recipient_phone ?? "").includes(needle) ||
        (inv.recipient_phone_masked ?? "").includes(needle),
    );
  }, [pendingInvitations.data, search]);

  const inviteCoach = useMutation({
    mutationFn: () => {
      const clean = toAsciiDigits(invitePhone).replace(/[^\d+]/g, "").trim();
      if (clean.length < 10) throw new Error("شماره همراه معتبر وارد کنید.");
      return api.inviteUser(orgId as string, {
        phone_number: clean,
        role: "COACH",
      });
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["org-coaches", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["coach-invitations", orgId] });
      setInviteOpen(false);
      setInvitePhone("");
      setInviteError(null);
      show("دعوت‌نامه برای مربی پیامک شد.", "success");
    },
    onError: (err) => {
      setInviteError(err instanceof ApiError ? err.message : err instanceof Error ? err.message : "ارسال دعوت انجام نشد.");
    },
  });

  // One confirm dialog covers all four membership actions; the server enforces
  // who may act (an admin, never on themselves or on another org admin).
  const act = useMutation({
    mutationFn: async (action: MemberAction) => {
      if (action.kind === "revoke") {
        return api.revokeInvitation(orgId as string, action.token);
      }
      if (action.kind === "remove") {
        return api.removeOrganizationMember(orgId as string, action.membershipId);
      }
      return api.suspendOrganizationMember(
        orgId as string,
        action.membershipId,
        action.kind === "suspend",
      );
    },
    onSuccess: (_res, action) => {
      void queryClient.invalidateQueries({ queryKey: ["org-coaches", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["coach-invitations", orgId] });
      setConfirmAction(null);
      show(
        action.kind === "revoke"
          ? "دعوت‌نامه لغو شد."
          : action.kind === "remove"
            ? "عضو از باشگاه حذف شد."
            : action.kind === "suspend"
              ? "عضو تعلیق شد."
              : "تعلیق عضو برداشته شد.",
        "success",
      );
    },
    onError: (err) => show(err instanceof Error ? err.message : "انجام نشد.", "error"),
  });

  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching || pendingInvitations.isRefetching}
      onRefresh={() => {
        void query.refetch();
        void pendingInvitations.refetch();
      }}
      contentContainerStyle={{ gap: theme.spacing.md }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Button label="بازگشت" variant="ghost" size="sm" onPress={() => router.back()} />
        <Button
          label="دعوت مربی"
          size="sm"
          icon={UserPlus}
          onPress={() => setInviteOpen(true)}
        />
      </View>

      <View style={{ gap: 4 }}>
        <AppText variant="display" weight="extrabold">
          کادر مربیان
        </AppText>
        <AppText variant="caption" tone="secondary">
          {toPersianDigits((query.data ?? []).length)} عضو در این فضا
        </AppText>
      </View>

      <Input
        placeholder="جست‌وجوی نام یا شماره"
        value={search}
        onChangeText={setSearch}
        leading={<Search size={17} color={theme.colors.textMuted} strokeWidth={2} />}
      />

      {pendingRows.length > 0 && (
        <View style={{ gap: theme.spacing.xs }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <AppText variant="overline" tone="muted">
              دعوت‌های در انتظار مربیان ({toPersianDigits(pendingRows.length)})
            </AppText>
            <Badge label="در انتظار ثبت‌نام" tone="warning" />
          </View>
          {pendingRows.map((invitation) => {
            const claimUrl =
              invitation.claim_url ||
              `https://bashgino.com/invite/${invitation.token}`;
            const isResending = resendingToken === invitation.token;
            const phone = invitation.recipient_phone_masked ?? invitation.recipient_phone;

            return (
              <Card
                key={invitation.token}
                style={{
                  gap: 8,
                  backgroundColor: theme.colors.warningSubtle,
                  borderColor: theme.colors.warningBorder,
                }}
              >
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                  }}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="caption" weight="semibold" numeric>
                      {ltrIsolate(phone)}
                    </AppText>
                    <AppText variant="overline" tone="secondary">
                      {invitation.sms_sent ? "لینک دعوت پیامک شده است" : "در انتظار ثبت‌نام"}
                    </AppText>
                    {invitation.created_at ? (
                      <AppText variant="overline" tone="muted">
                        تاریخ دعوت: {formatJalaliDate(invitation.created_at, { format: "medium" })}
                      </AppText>
                    ) : null}
                  </View>
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <Button
                      label="کپی لینک"
                      size="sm"
                      variant="secondary"
                      icon={Copy}
                      onPress={async () => {
                        await Clipboard.setStringAsync(claimUrl);
                        show("لینک دعوت کپی شد.", "success");
                      }}
                    />
                    <Button
                      label="ارسال دوباره"
                      size="sm"
                      variant="outline"
                      icon={Send}
                      loading={isResending}
                      disabled={Boolean(resendingToken)}
                      onPress={async () => {
                        setResendingToken(invitation.token);
                        try {
                          await api.resendInvitation(orgId as string, invitation.token);
                          show("دعوت‌نامه دوباره ارسال شد.", "success");
                          void pendingInvitations.refetch();
                        } catch (err) {
                          show(err instanceof Error ? err.message : "ارسال انجام نشد.", "error");
                        } finally {
                          setResendingToken(null);
                        }
                      }}
                    />
                  </View>
                </View>
                <Button
                  label="لغو دعوت"
                  size="sm"
                  variant="outline"
                  icon={Trash2}
                  onPress={() => setConfirmAction({ kind: "revoke", token: invitation.token })}
                />
              </Card>
            );
          })}
        </View>
      )}

      {query.isLoading ? (
        <SkeletonCard rows={4} />
      ) : query.isError ? (
        <ErrorState message="کادر مربیان بارگذاری نشد." onRetry={() => void query.refetch()} />
      ) : rows.length === 0 ? (
        <EmptyState
          title="مربی‌ای یافت نشد"
          description="با دعوت مربی، کادر باشگاه را کامل کنید."
          icon={<UserCog size={24} color={theme.colors.brandInk} strokeWidth={1.8} />}
          action={
            <Button
              label="دعوت اولین مربی"
              icon={Plus}
              onPress={() => setInviteOpen(true)}
            />
          }
        />
      ) : (
        <View style={{ gap: theme.spacing.sm }}>
          {rows.map((coach) => (
            <Card key={coach.membership_id} style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <Avatar name={coach.full_name} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="body" weight="semibold" numberOfLines={1}>
                    {coach.full_name}
                  </AppText>
                  <AppText variant="caption" tone="muted" numeric>
                    {ltrIsolate(coach.phone_number ?? "—")}
                  </AppText>
                </View>
                {coach.role === "ORG_ADMIN" ? (
                  <Badge
                    label="مدیر"
                    tone="primary"
                    icon={<ShieldCheck size={12} color={theme.colors.brandInk} strokeWidth={2} />}
                  />
                ) : (
                  <Badge label="مربی" tone="neutral" />
                )}
                {coach.is_suspended ? (
                  <Badge
                    label="تعلیق‌شده"
                    tone="warning"
                    icon={<Ban size={12} color={theme.colors.warning} strokeWidth={2} />}
                  />
                ) : null}
              </View>
              <View
                style={{
                  flexDirection: "row",
                  justifyContent: "space-between",
                  gap: 8,
                  paddingTop: 8,
                  borderTopWidth: 1,
                  borderTopColor: theme.colors.border,
                }}
              >
                <Metric label="شاگرد" value={toPersianDigits(coach.client_count)} />
                <Metric label="برنامه فعال" value={toPersianDigits(coach.active_plans)} />
                <Metric label="عضویت" value={formatJalaliDate(coach.joined_at, { format: "medium" })} />
              </View>
              {coach.role !== "ORG_ADMIN" ? (
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <Button
                    label={coach.is_suspended ? "رفع تعلیق" : "تعلیق عضو"}
                    size="sm"
                    variant="secondary"
                    style={{ flex: 1 }}
                    onPress={() =>
                      setConfirmAction({
                        kind: coach.is_suspended ? "unsuspend" : "suspend",
                        membershipId: coach.membership_id,
                        name: coach.full_name,
                      })
                    }
                  />
                  <Button
                    label="حذف از باشگاه"
                    size="sm"
                    variant="outline"
                    icon={Trash2}
                    style={{ flex: 1 }}
                    onPress={() =>
                      setConfirmAction({
                        kind: "remove",
                        membershipId: coach.membership_id,
                        name: coach.full_name,
                      })
                    }
                  />
                </View>
              ) : null}
            </Card>
          ))}
        </View>
      )}

      {/* Invite Coach Sheet */}
      <Sheet
        visible={inviteOpen}
        onClose={() => setInviteOpen(false)}
        title="دعوت مربی به باشگاه"
        description="لینک دعوت به شماره تلفن واردشده پیامک می‌شود."
        footer={
          <Button
            label="ارسال دعوت‌نامه"
            fullWidth
            loading={inviteCoach.isPending}
            onPress={() => inviteCoach.mutate()}
          />
        }
      >
        <View style={{ gap: theme.spacing.md }}>
          <Input
            label="شماره موبایل مربی"
            placeholder="09123456789"
            value={invitePhone}
            onChangeText={(val) => setInvitePhone(toAsciiDigits(val).replace(/[^\d+]/g, "").slice(0, 13))}
            keyboardType="phone-pad"
            numeric
            required
          />
          <FieldError message={inviteError} />
        </View>
      </Sheet>

      <Dialog
        visible={Boolean(confirmAction)}
        title={
          confirmAction?.kind === "revoke"
            ? "لغو دعوت‌نامه؟"
            : confirmAction?.kind === "remove"
              ? "حذف عضو از باشگاه؟"
              : confirmAction?.kind === "suspend"
                ? "تعلیق این عضو؟"
                : "رفع تعلیق این عضو؟"
        }
        message={
          confirmAction?.kind === "revoke"
            ? "لینک این دعوت‌نامه از کار می‌افتد و از فهرست «در انتظار پاسخ» حذف می‌شود."
            : confirmAction?.kind === "remove"
              ? `«${confirmAction.name}» از باشگاه حذف می‌شود و دسترسی‌اش قطع می‌شود. اطلاعاتش پاک نمی‌شود و با دعوت تازه برمی‌گردد.`
              : confirmAction?.kind === "suspend"
                ? `«${confirmAction.name}» تا رفع تعلیق نمی‌تواند وارد این باشگاه شود یا در آن کاری انجام دهد.`
                : confirmAction?.name
                  ? `«${confirmAction.name}» دوباره به این باشگاه دسترسی پیدا می‌کند.`
                  : undefined
        }
        confirmLabel={
          confirmAction?.kind === "revoke"
            ? "لغو دعوت"
            : confirmAction?.kind === "remove"
              ? "حذف از باشگاه"
              : confirmAction?.kind === "suspend"
                ? "تعلیق"
                : "رفع تعلیق"
        }
        destructive={confirmAction?.kind === "remove" || confirmAction?.kind === "revoke"}
        busy={act.isPending}
        onCancel={() => {
          if (!act.isPending) setConfirmAction(null);
        }}
        onConfirm={() => {
          if (confirmAction) act.mutate(confirmAction);
        }}
      />
    </AppScreen>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, gap: 2, alignItems: "center" }}>
      <AppText variant="overline" tone="muted">
        {label}
      </AppText>
      <AppText variant="caption" weight="semibold" numeric>
        {value}
      </AppText>
    </View>
  );
}
