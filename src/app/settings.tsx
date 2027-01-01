import { useMutation, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Building2, CreditCard, HelpCircle, KeyRound, Lock, LogOut, Moon, RefreshCw, Smartphone, Sun, UserCheck, Zap } from "lucide-react-native";
import { useState } from "react";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { FieldError, Input, PasswordMeter } from "@/components/ui/form";
import { SkeletonCard, StatTile } from "@/components/ui/layout";
import { Dialog, useSnackbar } from "@/components/ui/overlay";
import { Avatar, Badge, Card, Divider, SectionHeader } from "@/components/ui/surface";
import { SegmentedTabs } from "@/components/ui/tabs";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { ApiError } from "@/services/api/client";
import * as api from "@/services/api/endpoints";
import { installedAppVersion } from "@/services/appUpdate/version";
import { useAppUpdate } from "@/store/appUpdate";
import { useSession } from "@/store/session";
import { useTheme, useThemeMode, type ThemeMode } from "@/theme";
import { assessPassword, formatJalaliDate, toPersianDigits } from "@bashgino/domain";

type SettingsTab = "profile" | "security" | "spaces" | "appearance";

/**
 * Settings and Account Management.
 *
 * Full parity with Web:
 * 1. Profile: Full name & email editing
 * 2. Security: Password change with validation
 * 3. Spaces: Workspace switcher & space details
 * 4. Appearance: Theme control & logout
 */
export default function SettingsScreen() {
  const theme = useTheme();
  const { show } = useSnackbar();
  const { mode, setMode } = useThemeMode();

  const user = useSession((state) => state.user);
  const workspaces = useSession((state) => state.workspaces);
  const activeOrg = useSession((state) => state.activeOrg);
  const canManageBilling =
    activeOrg?.role === "ORG_ADMIN" ||
    (activeOrg?.role === "COACH" && activeOrg?.organization_type === "SOLO_STUDIO");
  const setActiveOrg = useSession((state) => state.setActiveOrg);
  const updateMe = useSession((state) => state.updateMe);
  const reloadWorkspaces = useSession((state) => state.reloadWorkspaces);
  const logout = useSession((state) => state.logout);
  const refreshUpdate = useAppUpdate((state) => state.refresh);

  const [tab, setTab] = useState<SettingsTab>("profile");
  const [confirmLogout, setConfirmLogout] = useState(false);
  const installed = installedAppVersion();

  // Profile State
  const [fullName, setFullName] = useState(user?.full_name ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [bio, setBio] = useState(user?.profile?.bio ?? user?.bio ?? "");
  const [profileError, setProfileError] = useState<string | null>(null);

  // Security State
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [securityError, setSecurityError] = useState<string | null>(null);

  // Space Details State (Admin/Coach)
  const [spaceName, setSpaceName] = useState(activeOrg?.name ?? "");
  const [spaceError, setSpaceError] = useState<string | null>(null);

  const subQuery = useQuery({
    queryKey: ["workspace-subscription", activeOrg?.id],
    queryFn: () => (activeOrg?.id ? api.getSubscription(activeOrg.id) : null),
    enabled: Boolean(activeOrg?.id),
  });

  const assessment = assessPassword(newPassword);

  const saveProfile = useMutation({
    mutationFn: () =>
      updateMe({
        full_name: fullName.trim(),
        email: email.trim() || null,
        bio: bio.trim(),
      }),
    onSuccess: (updatedUser) => {
      setFullName(updatedUser.full_name ?? "");
      setEmail(updatedUser.email ?? "");
      setBio(updatedUser.profile?.bio ?? updatedUser.bio ?? "");
      setProfileError(null);
      show("پروفایل با موفقیت ذخیره شد.", "success");
    },
    onError: (err) => {
      setProfileError(err instanceof ApiError ? err.message : "خطا در ذخیره پروفایل.");
    },
  });

  const savePassword = useMutation({
    mutationFn: () => {
      if (!currentPassword) {
        throw new Error("رمز عبور فعلی را وارد کنید.");
      }
      if (!assessment.ok) {
        throw new Error(assessment.hint ?? "رمز عبور جدید شرایط لازم را ندارد.");
      }
      if (newPassword !== confirmPassword) {
        throw new Error("تکرار رمز عبور جدید مطابقت ندارد.");
      }
      return api.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
        new_password_confirm: confirmPassword,
      });
    },
    onSuccess: () => {
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setSecurityError(null);
      show("رمز عبور با موفقیت تغییر کرد.", "success");
    },
    onError: (err) => {
      setSecurityError(err instanceof Error ? err.message : "تغییر رمز عبور انجام نشد.");
    },
  });

  const saveSpace = useMutation({
    mutationFn: () => {
      if (!activeOrg?.id) return Promise.resolve(null);
      return api.updateOrganization(activeOrg.id, { name: spaceName.trim() });
    },
    onSuccess: async () => {
      await reloadWorkspaces();
      setSpaceError(null);
      show("نام فضای کاری به‌روزرسانی شد.", "success");
    },
    onError: (err) => {
      setSpaceError(err instanceof ApiError ? err.message : "خطا در ذخیره مشخصات فضا.");
    },
  });

  return (
    <AppScreen showHeader={false} contentContainerStyle={{ gap: theme.spacing.lg }}>
      <Button
        label="بازگشت"
        variant="ghost"
        size="sm"
        onPress={() => router.back()}
        style={{ alignSelf: "flex-start" }}
      />

      {/* User Header */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
        <Avatar
          name={user?.full_name ?? "?"}
          url={user?.profile?.avatar_url ?? user?.avatar_url ?? null}
          size={52}
        />
        <View style={{ flex: 1 }}>
          <AppText variant="title" numberOfLines={1}>
            {user?.full_name ?? "کاربر"}
          </AppText>
          <AppText variant="caption" tone="secondary" numeric>
            {ltrIsolate(user?.phone_number ?? "—")}
          </AppText>
        </View>
      </View>

      {/* Tabs */}
      <SegmentedTabs
        value={tab}
        onChange={(val) => setTab(val as SettingsTab)}
        options={[
          { key: "profile", label: "پروفایل" },
          { key: "security", label: "امنیت" },
          { key: "spaces", label: "فضاها" },
          { key: "appearance", label: "ظاهر" },
        ]}
      />

      {/* ── TAB 1: PROFILE ────────────────────────────────────────── */}
      {tab === "profile" && (
        <View style={{ gap: theme.spacing.md }}>
          <Card style={{ gap: theme.spacing.md }}>
          <SectionHeader
            title="اطلاعات حساب کاربری"
            icon={<UserCheck size={18} color={theme.colors.brandInk} strokeWidth={2} />}
          />

          <Input
            label="نام و نام خانوادگی"
            value={fullName}
            onChangeText={setFullName}
            placeholder="مثال: علی رضایی"
            required
          />

          <Input
            label="ایمیل"
            value={email}
            onChangeText={setEmail}
            placeholder="example@mail.com"
            keyboardType="email-address"
            autoCapitalize="none"
          />

          <Input
            label="درباره من (بیوگرافی)"
            value={bio}
            onChangeText={setBio}
            placeholder="درباره خود، تخصص یا علاقه‌مندی‌ها..."
            multiline
            numberOfLines={3}
          />

          <Input
            label="شماره موبایل"
            value={ltrIsolate(user?.phone_number ?? "—")}
            editable={false}
            numeric
          />

          <FieldError message={profileError} />

          <Button
            label="ذخیره تغییرات پروفایل"
            onPress={() => saveProfile.mutate()}
            loading={saveProfile.isPending}
            fullWidth
            size="md"
          />
        </Card>

        {/* Subscription Status & Client Capacity in Profile View */}
        {activeOrg?.id ? (
          <Card style={{ gap: theme.spacing.md }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <SectionHeader
                title="وضعیت اشتراک و ظرفیت"
                icon={<Zap size={18} color={theme.colors.brandInk} strokeWidth={2} />}
              />
              {subQuery.data ? (
                <Badge
                  label={subQuery.data.is_active ? "فعال" : "منقضی شده"}
                  tone={subQuery.data.is_active ? "success" : "warning"}
                />
              ) : null}
            </View>
            <Divider />
            {subQuery.isLoading ? (
              <SkeletonCard rows={2} />
            ) : subQuery.data ? (
              <View style={{ gap: theme.spacing.sm }}>
                <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                  <AppText variant="body" weight="semibold">
                    {subQuery.data.plan?.name_fa || subQuery.data.plan?.name_en || "طرح پایه"}
                  </AppText>
                  {subQuery.data.ends_at ? (
                    <AppText variant="caption" tone="muted">
                      انقضا: {formatJalaliDate(subQuery.data.ends_at, { format: "medium" })}
                    </AppText>
                  ) : null}
                </View>
                <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
                  <StatTile
                    label="اعتبار باقی‌مانده"
                    value={`${toPersianDigits(Math.max(0, subQuery.data.days_remaining || 0))} روز`}
                    tone="brand"
                  />
                  <StatTile
                    label="ظرفیت شاگردان"
                    value={
                      subQuery.data.seats_limit
                        ? `${toPersianDigits(subQuery.data.seats_used || 0)} از ${toPersianDigits(subQuery.data.seats_limit)}`
                        : "نامحدود"
                    }
                  />
                </View>
              </View>
            ) : (
              <AppText variant="caption" tone="secondary">
                اطلاعات اشتراک برای این فضا در دسترس نیست.
              </AppText>
            )}
            <Button
              label="مدیریت طرح و اشتراک‌ها"
              variant="outline"
              icon={CreditCard}
              onPress={() => router.push("/billing")}
            />
          </Card>
        ) : null}
      </View>
      )}

      {/* ── TAB 2: SECURITY ───────────────────────────────────────── */}
      {tab === "security" && (
        <Card style={{ gap: theme.spacing.md }}>
          <SectionHeader
            title="تغییر رمز عبور"
            icon={<Lock size={18} color={theme.colors.brandInk} strokeWidth={2} />}
          />

          <Input
            label="رمز عبور فعلی"
            value={currentPassword}
            onChangeText={setCurrentPassword}
            placeholder="رمز عبور کنونی خود را وارد کنید"
            secureTextEntry
            secureToggle
            required
          />

          <View style={{ gap: 8 }}>
            <Input
              label="رمز عبور جدید"
              value={newPassword}
              onChangeText={setNewPassword}
              placeholder="حداقل ۸ کاراکتر شامل حروف و اعداد"
              secureTextEntry
              secureToggle
              required
            />
            <PasswordMeter
              hasLength={assessment.hasLength}
              hasWordAndNumber={assessment.hasWordAndNumber}
              level={assessment.level}
              visible={newPassword.length > 0}
            />
          </View>

          <Input
            label="تکرار رمز عبور جدید"
            value={confirmPassword}
            onChangeText={setConfirmPassword}
            placeholder="تکرار رمز عبور جدید"
            secureTextEntry
            secureToggle
            error={confirmPassword.length > 0 && confirmPassword !== newPassword ? "تکرار رمز مطابقت ندارد." : null}
            required
          />

          <FieldError message={securityError} />

          <Button
            label="به‌روزرسانی رمز عبور"
            icon={KeyRound}
            onPress={() => savePassword.mutate()}
            loading={savePassword.isPending}
            fullWidth
            size="md"
          />
        </Card>
      )}

      {/* ── TAB 3: SPACES ─────────────────────────────────────────── */}
      {tab === "spaces" && (
        <View style={{ gap: theme.spacing.md }}>
          <Card style={{ gap: 10 }}>
            <SectionHeader
              title="فضاهای کاری شما"
              hint={`${workspaces.length} فضا`}
              icon={<Building2 size={18} color={theme.colors.brandInk} strokeWidth={2} />}
            />
            <Divider />
            {workspaces.map((workspace) => (
              <Card
                key={workspace.id}
                padded={false}
                onPress={() => void setActiveOrg(workspace.id)}
                style={{
                  padding: theme.spacing.md,
                  borderColor: workspace.id === activeOrg?.id ? theme.colors.selected : theme.colors.border,
                  backgroundColor:
                    workspace.id === activeOrg?.id ? theme.colors.primarySubtle : theme.colors.surface,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <View style={{ flex: 1 }}>
                    <AppText variant="body" weight="medium" numberOfLines={1}>
                      {workspace.name}
                    </AppText>
                    <AppText variant="caption" tone="muted">
                      {workspace.role === "ORG_ADMIN"
                        ? "مدیر"
                        : workspace.role === "CLIENT"
                          ? "ورزشکار"
                          : "مربی"}
                      {" · "}
                      {workspace.organization_type === "GYM" ? "باشگاه" : "فضای شخصی"}
                    </AppText>
                  </View>
                  {workspace.id === activeOrg?.id ? <Badge label="فعال" tone="primary" /> : null}
                </View>
              </Card>
            ))}
          </Card>

          {/* Edit current space name if admin or coach */}
          {activeOrg?.role === "ORG_ADMIN" || activeOrg?.role === "COACH" ? (
            <Card style={{ gap: theme.spacing.md }}>
              <SectionHeader title="مشخصات فضای فعال" />
              <Input
                label="نام فضا / مجموعه"
                value={spaceName}
                onChangeText={setSpaceName}
                placeholder="نام باشگاه یا مجموعه"
                required
              />
              <FieldError message={spaceError} />
              <Button
                label="ذخیره نام فضا"
                size="sm"
                variant="outline"
                loading={saveSpace.isPending}
                onPress={() => saveSpace.mutate()}
              />
            </Card>
          ) : null}

          {canManageBilling ? (
            <Button
              label="مدیریت طرح و اشتراک‌ها"
              variant="outline"
              icon={CreditCard}
              onPress={() => router.push("/billing")}
            />
          ) : null}
        </View>
      )}

      {/* ── TAB 4: APPEARANCE & ABOUT ──────────────────────────────── */}
      {tab === "appearance" && (
        <View style={{ gap: theme.spacing.md }}>
          <Card style={{ gap: 10 }}>
            <SectionHeader title="ظاهر برنامه" icon={<Moon size={18} color={theme.colors.brandInk} strokeWidth={2} />} />
            <SegmentedTabs
              value={mode}
              onChange={(next) => setMode(next as ThemeMode)}
              options={[
                { key: "light", label: "روشن" },
                { key: "dark", label: "تیره" },
                { key: "system", label: "سیستم" },
              ]}
            />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {mode === "dark" ? (
                <Moon size={13} color={theme.colors.textMuted} strokeWidth={2} />
              ) : mode === "light" ? (
                <Sun size={13} color={theme.colors.textMuted} strokeWidth={2} />
              ) : (
                <Smartphone size={13} color={theme.colors.textMuted} strokeWidth={2} />
              )}
              <AppText variant="overline" tone="muted">
                {mode === "system" ? "هم‌راستا با تنظیمات گوشی" : "انتخاب دستی شما"}
              </AppText>
            </View>
          </Card>

          <Card style={{ gap: 10 }}>
            <SectionHeader title="درباره باشگینو" />
            <AppText variant="caption" tone="secondary">
              باشگینو — سامانه هوشمند مدیریت و تمرین ورزشی.
            </AppText>
            <AppText variant="caption" tone="secondary" numeric>
              نسخه اپلیکیشن {installed.version}
              {installed.versionCode > 0 ? ` (کد ${installed.versionCode})` : ""}
            </AppText>
            <Button
              label="بررسی بروزرسانی"
              variant="secondary"
              size="sm"
              icon={RefreshCw}
              onPress={() => void refreshUpdate()}
              style={{ alignSelf: "flex-start" }}
            />
            <Brand size={30} tagline="نسخه اندروید" />
            <Button
              label="مشاهده شرایط و قوانین استفاده"
              variant="outline"
              size="sm"
              onPress={() => router.push("/terms")}
            />
            <Button
              label="پشتیبانی و تیکت‌ها"
              variant="outline"
              size="sm"
              icon={HelpCircle}
              onPress={() => router.push("/support" as never)}
            />
          </Card>

          <Button
            label="خروج از حساب"
            variant="secondary"
            icon={LogOut}
            onPress={() => setConfirmLogout(true)}
          />
        </View>
      )}

      <Dialog
        visible={confirmLogout}
        title="خروج از حساب"
        message="برای ورود دوباره به شماره موبایل و رمز عبور نیاز دارید."
        confirmLabel="خروج"
        destructive
        onCancel={() => setConfirmLogout(false)}
        onConfirm={async () => {
          await logout();
          setConfirmLogout(false);
          router.replace("/login");
        }}
      />
    </AppScreen>
  );
}
