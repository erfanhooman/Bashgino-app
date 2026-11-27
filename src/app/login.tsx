import { router, useLocalSearchParams } from "expo-router";
import { Phone, ShieldCheck } from "lucide-react-native";
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { FieldError, Input } from "@/components/ui/form";
import { Card } from "@/components/ui/surface";
import { AppText, PageTitle } from "@/components/ui/text";
import { loginFailure, rateLimitedMessage, type LoginField } from "@/services/api/authErrors";
import { useSession } from "@/store/session";
import { useTheme } from "@/theme";
import { toAsciiDigits, toPersianDigits } from "@bashgino/domain";

interface LoginFailureState {
  message: string;
  field: LoginField | null;
  /** Epoch ms when a 429 lockout ends; null for every other failure. */
  retryUntil: number | null;
}

/**
 * Sign-in.
 *
 * Password-only, like the web: no OTP step and no verification gate. The
 * `identifier` param pre-fills the phone (the invite flow sends people here) and
 * is never trusted for authentication — the server decides who the password
 * belongs to.
 */
export default function LoginScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ identifier?: string; phone?: string; expired?: string }>();
  const login = useSession((state) => state.login);
  const bootstrapError = useSession((state) => state.bootstrapError);

  const [phone, setPhone] = useState(() => {
    const prefill = params.identifier ?? params.phone ?? "";
    return toAsciiDigits(String(prefill)).replace(/[^\d+]/g, "").slice(0, 13);
  });
  const [password, setPassword] = useState("");
  const [failure, setFailure] = useState<LoginFailureState | null>(() => {
    const initial = bootstrapError ?? (params.expired ? "نشست شما منقضی شد. دوباره وارد شوید." : null);
    return initial ? { message: initial, field: null, retryUntil: null } : null;
  });
  const [now, setNow] = useState(() => Date.now());
  const [busy, setBusy] = useState(false);

  const retryUntil = failure?.retryUntil ?? 0;
  const retryRemaining = retryUntil > now ? Math.ceil((retryUntil - now) / 1000) : 0;
  const failureMessage = failure
    ? failure.retryUntil !== null
      ? rateLimitedMessage(retryRemaining)
      : failure.message
    : null;

  useEffect(() => {
    if (!retryUntil) return;
    const timer = setInterval(() => {
      const current = Date.now();
      setNow(current);
      if (current >= retryUntil) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [retryUntil]);

  const submit = async () => {
    if (retryRemaining > 0) return;
    setFailure(null);
    const identifier = toAsciiDigits(phone).trim();
    if (!identifier) {
      setFailure({ message: "شماره موبایل را وارد کنید.", field: "identifier", retryUntil: null });
      return;
    }
    if (!password) {
      setFailure({ message: "رمز عبور را وارد کنید.", field: "password", retryUntil: null });
      return;
    }

    setBusy(true);
    try {
      await login(identifier, password);
      router.replace("/dashboard");
    } catch (err) {
      // Branch on the transport status: 401 = rejected credentials, 429 =
      // server lockout with Retry-After, 503 = outage, 0 = no connection.
      const mapped = loginFailure(err);
      setFailure({
        message: mapped.message,
        field: mapped.field,
        retryUntil:
          mapped.retryAfterSeconds !== null && mapped.retryAfterSeconds > 0
            ? Date.now() + mapped.retryAfterSeconds * 1000
            : null,
      });
      setNow(Date.now());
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
          paddingTop: insets.top + theme.spacing["3xl"],
          paddingBottom: insets.bottom + theme.spacing["3xl"],
          paddingHorizontal: theme.spacing.xl,
          gap: theme.spacing["2xl"],
        }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={{ gap: 18 }}>
          <Brand size={52} tagline="سامانه هوشمند مدیریت و تمرین ورزشی" />
          <View style={{ gap: 6 }}>
            <PageTitle>ورود به حساب</PageTitle>
            <AppText variant="caption" tone="secondary">
              با شماره موبایل و رمز عبور وارد شوید. اگر دعوت‌نامه دریافت کرده‌اید، از همان
              لینک پیامک‌شده وارد شوید.
            </AppText>
          </View>
        </View>

        <Card style={{ gap: theme.spacing.lg }}>
          <Input
            label="شماره موبایل"
            placeholder="09123456789"
            value={phone}
            error={failure?.field === "identifier" ? failure.message : null}
            onChangeText={(value) => {
              setPhone(toAsciiDigits(value).replace(/[^\d+]/g, "").slice(0, 13));
              if (failure?.field === "identifier") setFailure(null);
            }}
            keyboardType="phone-pad"
            textContentType="telephoneNumber"
            autoComplete="tel"
            numeric
            leading={<Phone size={17} color={theme.colors.textMuted} strokeWidth={2} />}
            required
          />

          <Input
            label="رمز عبور"
            placeholder="رمز عبور خود را وارد کنید"
            value={password}
            error={failure?.field === "password" ? failure.message : null}
            onChangeText={(value) => {
              setPassword(value);
              if (failure?.field === "password") setFailure(null);
            }}
            secureTextEntry
            secureToggle
            autoCapitalize="none"
            autoComplete="password"
            textContentType="password"
            onSubmitEditing={submit}
            returnKeyType="go"
            required
          />

          <FieldError message={failure && failure.field === null ? failureMessage : null} />

          <Button
            label={
              retryRemaining > 0
                ? `تلاش دوباره تا ${toPersianDigits(retryRemaining)} ثانیه`
                : "ورود به حساب"
            }
            onPress={submit}
            loading={busy}
            disabled={retryRemaining > 0}
            fullWidth
            size="lg"
          />

          <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
            <Pressable
              accessibilityRole="link"
              accessibilityLabel="فراموشی رمز عبور"
              onPress={() => router.push({ pathname: "/forgot-password", params: { phone } })}
              style={{ paddingVertical: 6 }}
            >
              <AppText variant="caption" weight="medium" tone="brand">
                رمز عبور را فراموش کرده‌اید؟
              </AppText>
            </Pressable>

            <Pressable
              accessibilityRole="link"
              accessibilityLabel="ثبت‌نام مربی"
              onPress={() => router.push("/register")}
              style={{ paddingVertical: 6 }}
            >
              <AppText variant="caption" weight="medium" tone="brand">
                ثبت‌نام مربی / باشگاه
              </AppText>
            </Pressable>
          </View>
        </Card>

        <View
          style={{
            flexDirection: "row",
            alignItems: "flex-start",
            gap: 8,
            padding: theme.spacing.md,
            borderRadius: theme.radius.md,
            backgroundColor: theme.colors.surfaceSubtle,
          }}
        >
          <ShieldCheck size={16} color={theme.colors.textMuted} strokeWidth={2} />
          <AppText variant="caption" tone="muted" style={{ flex: 1 }}>
            نشست شما روی همین دستگاه و به‌صورت امن نگهداری می‌شود. برای استفاده مشترک، از
            حساب شخصی خود خارج شوید.
          </AppText>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
