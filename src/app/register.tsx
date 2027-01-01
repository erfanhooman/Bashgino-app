import { router } from "expo-router";
import { ArrowRight, KeyRound, Phone, ShieldCheck } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { FieldError, Input, PasswordMeter } from "@/components/ui/form";
import { useSnackbar } from "@/components/ui/overlay";
import { Card, Divider } from "@/components/ui/surface";
import { SegmentedTabs } from "@/components/ui/tabs";
import { AppText, PageTitle, ltrIsolate } from "@/components/ui/text";
import { ApiError } from "@/services/api/client";
import * as api from "@/services/api/endpoints";
import { useSession } from "@/store/session";
import { useTheme } from "@/theme";
import { assessPassword, toAsciiDigits, toPersianDigits } from "@bashgino/domain";

type RegisterStep = "phone" | "otp" | "details" | "password";

/**
 * Mobile Registration Wizard.
 *
 * Full mobile onboarding for Coaches and Gym Administrators:
 * 1. Phone number entry & OTP dispatch
 * 2. OTP code verification
 * 3. Role / Space details (Coach vs Gym)
 * 4. Password setup & Terms agreement
 */
export default function RegisterScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const { show } = useSnackbar();
  const bootstrap = useSession((state) => state.bootstrap);

  const [step, setStep] = useState<RegisterStep>("phone");
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [verificationId, setVerificationId] = useState<string | null>(null);

  // Profile & Space
  const [accountType, setAccountType] = useState<"COACH" | "ORGANIZATION">("COACH");
  const [fullName, setFullName] = useState("");
  const [spaceName, setSpaceName] = useState("");
  const [email, setEmail] = useState("");

  // Password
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

  // Step 1: Send OTP
  const handleSendOtp = async () => {
    setError(null);
    const cleanPhone = toAsciiDigits(phone).replace(/[^\d+]/g, "").trim();
    if (cleanPhone.length < 10) {
      setError("شماره تلفن همراه معتبر وارد کنید.");
      return;
    }
    setBusy(true);
    try {
      await api.sendOtp(cleanPhone, "REGISTRATION");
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
    const cleanCode = toAsciiDigits(code).trim();
    if (cleanCode.length < 4) {
      setError("کد تأیید را وارد کنید.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.verifyRegistration(toAsciiDigits(phone).trim(), cleanCode);
      setVerificationId(res.verification_id);
      setStep("details");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "کد تأیید اشتباه یا منقضی شده است.");
    } finally {
      setBusy(false);
    }
  };

  // Step 3: Advance to password
  const handleDetailsNext = () => {
    setError(null);
    if (!fullName.trim()) {
      setError("نام و نام خانوادگی خود را وارد کنید.");
      return;
    }
    if (!spaceName.trim()) {
      setError("نام فضا یا باشگاه را وارد کنید.");
      return;
    }
    setStep("password");
  };

  // Step 4: Final Register
  const handleCompleteRegister = async () => {
    setError(null);
    if (!assessment.ok) {
      setError(assessment.hint ?? "رمز عبور شرایط لازم را ندارد.");
      return;
    }
    if (password !== confirmPassword) {
      setError("تکرار رمز عبور مطابقت ندارد.");
      return;
    }
    if (!verificationId) {
      setError("خطای احراز هویت. لطفاً مجدداً شماره را تأیید کنید.");
      setStep("phone");
      return;
    }

    setBusy(true);
    try {
      await api.register({
        full_name: fullName.trim(),
        phone_number: toAsciiDigits(phone).trim(),
        email: email.trim() || undefined,
        password,
        password_confirm: confirmPassword,
        account_type: accountType,
        organization_name: spaceName.trim(),
        verification_id: verificationId,
        terms_accepted: true,
      });

      show("حساب کاربری شما با موفقیت ایجاد شد.", "success");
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
          paddingTop: insets.top + theme.spacing.lg,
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
            ورود به حساب
          </AppText>
        </Pressable>

        <Brand size={42} tagline="ثبت‌نام مربیان و مدیران باشگاه" />

        <Card style={{ gap: theme.spacing.lg }}>
          <View style={{ gap: 4 }}>
            <PageTitle>
              {step === "phone"
                ? "شماره همراه"
                : step === "otp"
                  ? "کد تأیید پیامک‌شده"
                  : step === "details"
                    ? "مشخصات و نوع فضا"
                    : "تعیین رمز عبور"}
            </PageTitle>
            <AppText variant="caption" tone="secondary">
              {step === "phone"
                ? "شماره موبایل خود را وارد کنید تا کد تأیید ارسال شود."
                : step === "otp"
                  ? `کد ارسال‌شده به ${ltrIsolate(toPersianDigits(phone))} را وارد کنید.`
                  : step === "details"
                    ? "اطلاعات هویتی و نوع فعالیت ورزشی خود را مشخص کنید."
                    : "رمز عبور ایمنی برای ورود به پنل تعریف کنید."}
            </AppText>
          </View>

          <Divider />

          {/* ── STEP 1: PHONE ────────────────────────────────────────── */}
          {step === "phone" && (
            <View style={{ gap: theme.spacing.md }}>
              <Input
                label="شماره موبایل"
                placeholder="09123456789"
                value={phone}
                onChangeText={(val) => setPhone(toAsciiDigits(val).replace(/[^\d+]/g, "").slice(0, 13))}
                keyboardType="phone-pad"
                textContentType="telephoneNumber"
                autoComplete="tel"
                numeric
                leading={<Phone size={17} color={theme.colors.textMuted} strokeWidth={2} />}
                required
              />

              <FieldError message={error} />

              <Button
                label="دریافت کد تأیید پیامکی"
                onPress={handleSendOtp}
                loading={busy}
                fullWidth
                size="lg"
              />
            </View>
          )}

          {/* ── STEP 2: OTP ─────────────────────────────────────────── */}
          {step === "otp" && (
            <View style={{ gap: theme.spacing.md }}>
              <Input
                label="کد تأیید"
                placeholder="۱۲۳۴۵۶"
                value={code}
                onChangeText={(val) => setCode(toPersianDigits(toAsciiDigits(val)).slice(0, 8))}
                keyboardType="number-pad"
                autoComplete="sms-otp"
                textContentType="oneTimeCode"
                leading={<KeyRound size={17} color={theme.colors.textMuted} strokeWidth={2} />}
                required
              />

              <FieldError message={error} />

              <Button
                label="بررسی کد تأیید"
                onPress={handleVerifyOtp}
                loading={busy}
                fullWidth
                size="lg"
              />

              <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setStep("phone")}
                  style={{ paddingVertical: 4 }}
                >
                  <AppText variant="caption" weight="medium" tone="brand">
                    تغییر شماره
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

          {/* ── STEP 3: DETAILS ─────────────────────────────────────── */}
          {step === "details" && (
            <View style={{ gap: theme.spacing.md }}>
              <View style={{ gap: 6 }}>
                <AppText variant="caption" weight="semibold" tone="secondary">
                  نوع فعالیت
                </AppText>
                <SegmentedTabs
                  value={accountType}
                  onChange={(val) => setAccountType(val as any)}
                  options={[
                    { key: "COACH", label: "مربی مستقل" },
                    { key: "ORGANIZATION", label: "باشگاه / مجموعه ورزشی" },
                  ]}
                />
              </View>

              <Input
                label="نام و نام خانوادگی"
                placeholder="مثال: علی رضایی"
                value={fullName}
                onChangeText={setFullName}
                required
              />

              <Input
                label={accountType === "COACH" ? "نام فضای مربیگری" : "نام باشگاه / مجموعه"}
                placeholder={accountType === "COACH" ? "مثال: آکادمی فیتنس رضایی" : "مثال: باشگاه ورزشی البرز"}
                value={spaceName}
                onChangeText={setSpaceName}
                required
              />

              <Input
                label="ایمیل (اختیاری)"
                placeholder="example@mail.com"
                value={email}
                onChangeText={setEmail}
                keyboardType="email-address"
                autoCapitalize="none"
              />

              <FieldError message={error} />

              <Button
                label="مرحله بعد: رمز عبور"
                onPress={handleDetailsNext}
                fullWidth
                size="lg"
              />
            </View>
          )}

          {/* ── STEP 4: PASSWORD & CONSENT ──────────────────────────── */}
          {step === "password" && (
            <View style={{ gap: theme.spacing.md }}>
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

              <Pressable
                accessibilityRole="button"
                onPress={() => router.push("/terms")}
                style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 4 }}
              >
                <ShieldCheck size={16} color={theme.colors.brandInk} strokeWidth={2} />
                <AppText variant="caption" tone="secondary" style={{ flex: 1 }}>
                  با کلیک روی تکمیل ثبت‌نام،{" "}
                  <AppText variant="caption" weight="bold" tone="brand">
                    شرایط و ضوابط باشگینو
                  </AppText>{" "}
                  را می‌پذیرید.
                </AppText>
              </Pressable>

              <FieldError message={error} />

              <Button
                label="تکمیل ثبت‌نام و ساخت فضا"
                onPress={handleCompleteRegister}
                loading={busy}
                fullWidth
                size="lg"
              />

              <Pressable
                accessibilityRole="button"
                onPress={() => setStep("details")}
                style={{ alignSelf: "flex-start", paddingVertical: 4 }}
              >
                <AppText variant="caption" weight="medium" tone="brand">
                  بازگشت به مشخصات
                </AppText>
              </Pressable>
            </View>
          )}
        </Card>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
