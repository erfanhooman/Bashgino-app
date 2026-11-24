import { useMutation, useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowRight, KeyRound, ShieldCheck, UserCheck } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { FieldError, Input, PasswordMeter } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, Divider } from "@/components/ui/surface";
import { AppText, PageTitle, ltrIsolate } from "@/components/ui/text";
import { ApiError } from "@/services/api/client";
import * as api from "@/services/api/endpoints";
import { useSession } from "@/store/session";
import { useTheme } from "@/theme";
import { assessPassword, toAsciiDigits, toPersianDigits } from "@bashgino/domain";

/**
 * Invitation claim screen.
 *
 * Allows an invited trainee or coach to claim an SMS invitation.
 * Handles both authenticated fast-accept and unauthenticated phone-OTP verification
 * and password setup.
 */
export default function InviteClaimScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ token: string }>();
  const { show } = useSnackbar();

  const token = params.token;
  const status = useSession((state) => state.status);
  const currentUser = useSession((state) => state.user);
  const bootstrap = useSession((state) => state.bootstrap);

  const [step, setStep] = useState<"verify" | "otp" | "profile">("verify");
  const [otpCode, setOtpCode] = useState("");
  const [verificationId, setVerificationId] = useState<string | null>(null);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) return;
    const timer = setTimeout(() => setResendIn((prev) => prev - 1), 1000);
    return () => clearTimeout(timer);
  }, [resendIn]);

  const assessment = assessPassword(password);

  const inviteQuery = useQuery({
    queryKey: ["invitation-info", token],
    queryFn: () => api.getInvitation(token),
    enabled: Boolean(token),
    retry: 1,
  });

  const invitation = inviteQuery.data;

  // Authenticated fast-claim
  const acceptExisting = useMutation({
    mutationFn: () => api.acceptInvitation(token),
    onSuccess: async () => {
      show("دعوت‌نامه با موفقیت پذیرفته شد.", "success");
      await bootstrap();
      router.replace("/dashboard");
    },
    onError: (err) => {
      setError(err instanceof ApiError ? err.message : "پذیرش دعوت‌نامه انجام نشد.");
    },
  });

  // Step 1: Send OTP to verify phone
  const handleSendOtp = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.sendInviteOtp(token);
      setStep("otp");
      setResendIn(60);
      show("کد تأیید برای شما پیامک شد.", "success");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ارسال پیامک با خطا مواجه شد.");
    } finally {
      setBusy(false);
    }
  };

  // Step 2: Verify OTP
  const handleVerifyOtp = async () => {
    setError(null);
    const cleanOtp = toAsciiDigits(otpCode).trim();
    if (cleanOtp.length < 4) {
      setError("کد تأیید معتبر وارد کنید.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.verifyInviteOtp(token, cleanOtp);
      setVerificationId(res.verification_id);
      setStep("profile");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "کد تأیید اشتباه یا منقضی شده است.");
    } finally {
      setBusy(false);
    }
  };

  // Step 3: Complete profile and claim
  const handleCompleteClaim = async () => {
    setError(null);
    if (!fullName.trim()) {
      setError("نام و نام خانوادگی را وارد کنید.");
      return;
    }
    if (!assessment.ok) {
      setError(assessment.hint ?? "رمز عبور شرایط لازم را ندارد.");
      return;
    }
    if (password !== confirmPassword) {
      setError("تکرار رمز عبور مطابقت ندارد.");
      return;
    }
    if (!verificationId) {
      setError("خطای احراز هویت. لطفاً مجدداً تلاش کنید.");
      setStep("verify");
      return;
    }

    setBusy(true);
    try {
      await api.claimInvitation(token, {
        verification_id: verificationId,
        full_name: fullName.trim(),
        password,
        password_confirm: confirmPassword,
        terms_accepted: true,
      });
      show("ثبت‌نام با موفقیت انجام شد.", "success");
      await bootstrap();
      router.replace("/dashboard");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "ثبت‌نام انجام نشد.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: theme.colors.bg }}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + theme.spacing["2xl"],
          paddingBottom: insets.bottom + theme.spacing["3xl"],
          paddingHorizontal: theme.spacing.xl,
          gap: theme.spacing.lg,
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="بازگشت"
          onPress={() => router.replace("/login")}
          style={{ flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start" }}
        >
          <ArrowRight size={18} color={theme.colors.textSecondary} strokeWidth={2} />
          <AppText variant="caption" tone="secondary">
            بازگشت به ورود
          </AppText>
        </Pressable>

        <Brand size={42} tagline="پذیرش دعوت‌نامه و ورود به فضا" />

        {inviteQuery.isLoading ? (
          <SkeletonCard rows={4} />
        ) : inviteQuery.isError || !invitation ? (
          <Card style={{ gap: theme.spacing.md }}>
            <ErrorState
              message="دعوت‌نامه یافت نشد یا منقضی شده است."
              onRetry={() => void inviteQuery.refetch()}
            />
            <Button label="ورود به حساب" onPress={() => router.replace("/login")} fullWidth />
          </Card>
        ) : (
          <Card style={{ gap: theme.spacing.lg }}>
            <View style={{ gap: 8 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                <Badge
                  label={invitation.role === "CLIENT" ? "ورزشکار" : "مربی"}
                  tone="primary"
                />
                <Badge label="دعوت‌نامه رسمی" tone="info" />
              </View>

              <PageTitle>
                دعوت به {invitation.organization_name || "باشگاه"}
              </PageTitle>

              {"inviter_name" in invitation && (invitation as any).inviter_name ? (
                <AppText variant="caption" tone="secondary">
                  ارسال‌شده توسط: {(invitation as any).inviter_name}
                </AppText>
              ) : null}
            </View>

            <Divider />

            {/* Authenticated user flow */}
            {status === "authenticated" && currentUser ? (
              <View style={{ gap: theme.spacing.md }}>
                <View
                  style={{
                    padding: theme.spacing.md,
                    borderRadius: theme.radius.md,
                    backgroundColor: theme.colors.surfaceSubtle,
                    gap: 6,
                  }}
                >
                  <AppText variant="body" weight="medium">
                    ورود با حساب: {currentUser.full_name}
                  </AppText>
                  <AppText variant="caption" tone="secondary" numeric>
                    شماره همراه: {ltrIsolate(currentUser.phone_number || "—")}
                  </AppText>
                </View>

                <FieldError message={error} />

                <Button
                  label="پذیرش دعوت‌نامه و پیوستن به فضا"
                  icon={UserCheck}
                  onPress={() => acceptExisting.mutate()}
                  loading={acceptExisting.isPending}
                  fullWidth
                  size="lg"
                />
              </View>
            ) : (
              /* Unauthenticated user flow */
              <View style={{ gap: theme.spacing.md }}>
                {step === "verify" && (
                  <View style={{ gap: theme.spacing.md }}>
                    <View
                      style={{
                        padding: theme.spacing.md,
                        borderRadius: theme.radius.md,
                        backgroundColor: theme.colors.surfaceSubtle,
                        gap: 6,
                      }}
                    >
                      <AppText variant="caption" tone="secondary">
                        این دعوت‌نامه برای شماره زیر صادر شده است:
                      </AppText>
                      <AppText variant="subtitle" weight="bold" numeric>
                        {ltrIsolate(invitation.recipient_phone || "—")}
                      </AppText>
                    </View>

                    <FieldError message={error} />

                    <Button
                      label="ارسال کد تأیید پیامکی"
                      onPress={handleSendOtp}
                      loading={busy}
                      fullWidth
                      size="lg"
                    />
                  </View>
                )}

                {step === "otp" && (
                  <View style={{ gap: theme.spacing.md }}>
                    <Input
                      label="کد تأیید پیامک‌شده"
                      placeholder="۱۲۳۴۵۶"
                      value={otpCode}
                      onChangeText={(val) => setOtpCode(toPersianDigits(toAsciiDigits(val)).slice(0, 8))}
                      keyboardType="number-pad"
                      autoComplete="sms-otp"
                      textContentType="oneTimeCode"
                      leading={<KeyRound size={17} color={theme.colors.textMuted} strokeWidth={2} />}
                      required
                    />

                    <FieldError message={error} />

                    <Button
                      label="تأیید شماره همراه"
                      onPress={handleVerifyOtp}
                      loading={busy}
                      fullWidth
                      size="lg"
                    />

                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => setStep("verify")}
                        style={{ paddingVertical: 4 }}
                      >
                        <AppText variant="caption" weight="medium" tone="brand">
                          بازگشت
                        </AppText>
                      </Pressable>

                      <Pressable
                        accessibilityRole="button"
                        disabled={resendIn > 0 || busy}
                        onPress={handleSendOtp}
                        style={{ paddingVertical: 4 }}
                      >
                        <AppText
                          variant="caption"
                          weight="medium"
                          tone={resendIn > 0 ? "muted" : "brand"}
                          numeric={resendIn > 0}
                        >
                          {resendIn > 0 ? `ارسال مجدد (${toPersianDigits(resendIn)} ثانیه)` : "ارسال مجدد کد"}
                        </AppText>
                      </Pressable>
                    </View>
                  </View>
                )}

                {step === "profile" && (
                  <View style={{ gap: theme.spacing.md }}>
                    <Input
                      label="نام و نام خانوادگی"
                      placeholder="مثال: علی رضایی"
                      value={fullName}
                      onChangeText={setFullName}
                      autoCapitalize="words"
                      required
                    />

                    <View style={{ gap: 8 }}>
                      <Input
                        label="تعیین رمز عبور"
                        placeholder="حداقل ۸ کاراکتر شامل حروف و اعداد"
                        value={password}
                        onChangeText={setPassword}
                        secureTextEntry
                        secureToggle
                        autoCapitalize="none"
                        required
                      />
                      <PasswordMeter
                        hasLength={assessment.hasLength}
                        hasWordAndNumber={assessment.hasWordAndNumber}
                        level={assessment.level}
                        visible={password.length > 0}
                      />
                    </View>

                    <Input
                      label="تکرار رمز عبور"
                      placeholder="تکرار رمز عبور جدید"
                      value={confirmPassword}
                      onChangeText={setConfirmPassword}
                      secureTextEntry
                      secureToggle
                      autoCapitalize="none"
                      error={confirmPassword.length > 0 && confirmPassword !== password ? "تکرار رمز مطابقت ندارد." : null}
                      required
                    />

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <ShieldCheck size={15} color={theme.colors.brandInk} strokeWidth={2} />
                      <AppText variant="caption" tone="muted">
                        با عضویت، شرایط و ضوابط باشگینو را می‌پذیرید.
                      </AppText>
                    </View>

                    <FieldError message={error} />

                    <Button
                      label="تکمیل ثبت‌نام و ورود"
                      onPress={handleCompleteClaim}
                      loading={busy}
                      fullWidth
                      size="lg"
                    />
                  </View>
                )}
              </View>
            )}
          </Card>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
