import { useMutation, useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ArrowRight, Check, CreditCard, Sparkles, Zap } from "lucide-react-native";
import { useEffect, useMemo, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { ErrorState, SkeletonCard, StatTile } from "@/components/ui/layout";
import { useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, Divider, SectionHeader } from "@/components/ui/surface";
import { SegmentedTabs } from "@/components/ui/tabs";
import { AppText, PageTitle } from "@/components/ui/text";
import { ApiError } from "@/services/api/client";
import * as api from "@/services/api/endpoints";
import { useOrgId, useSession } from "@/store/session";
import { useTheme } from "@/theme";
import { formatJalaliDate, toPersianDigits } from "@bashgino/domain";
import type { BillingPlan } from "@bashgino/types";

const DURATION_OPTIONS = [
  { key: "1", label: "۱ ماهه" },
  { key: "3", label: "۳ ماهه (۱۰٪)" },
  { key: "6", label: "۶ ماهه (۱۵٪)" },
  { key: "12", label: "سالانه (۲۵٪)" },
];

const DURATION_DISCOUNTS: Record<string, number> = {
  "1": 0,
  "3": 0.1,
  "6": 0.15,
  "12": 0.25,
};

export default function BillingScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();
  const orgId = useOrgId();
  const activeOrg = useSession((state) => state.activeOrg);
  const { show } = useSnackbar();

  const canManageBilling =
    activeOrg?.role === "ORG_ADMIN" ||
    (activeOrg?.role === "COACH" && activeOrg?.organization_type === "SOLO_STUDIO");

  const [duration, setDuration] = useState("1");
  const [selectedPlan, setSelectedPlan] = useState<string | null>(null);

  useEffect(() => {
    if (activeOrg && !canManageBilling) {
      router.back();
    }
  }, [activeOrg, canManageBilling]);

  const subQuery = useQuery({
    queryKey: ["workspace-subscription", orgId],
    queryFn: () => api.getSubscription(orgId),
    enabled: Boolean(orgId) && canManageBilling,
  });

  const plansQuery = useQuery({
    queryKey: ["billing-plans"],
    queryFn: () => api.getBillingPlans(),
    enabled: canManageBilling,
  });

  const subscription = subQuery.data;
  const plans = useMemo(() => plansQuery.data?.plans ?? [], [plansQuery.data]);

  const checkout = useMutation({
    mutationFn: (planSlug: string) => {
      setSelectedPlan(planSlug);
      const months = parseInt(duration, 10) || 1;
      return api.checkoutPlan(planSlug, months);
    },
    onSuccess: (res) => {
      const url = res.payment?.payment_url || res.payment?.redirect_url || res.payment?.gateway_url;
      if (url) {
        show("در حال انتقال به درگاه پرداخت…", "default");
        void Linking.openURL(url);
      } else {
        show("سفارش با موفقیت ایجاد شد.", "success");
      }
    },
    onError: (err) => {
      show(err instanceof ApiError ? err.message : "خطا در اتصال به درگاه پرداخت.", "error");
    },
    onSettled: () => {
      setSelectedPlan(null);
    },
  });

  if (activeOrg && !canManageBilling) {
    return (
      <View
        style={{
          flex: 1,
          backgroundColor: theme.colors.bg,
          justifyContent: "center",
          alignItems: "center",
          padding: theme.spacing.xl,
        }}
      >
        <Card style={{ gap: 12, alignItems: "center", padding: 24, width: "100%" }}>
          <AppText variant="subtitle" weight="bold">
            دسترسی محدود
          </AppText>
          <AppText variant="caption" tone="secondary" style={{ textAlign: "center" }}>
            تنها مدیر یا مالک باشگاه امکان مشاهده و مدیریت اشتراک و پلن‌ها را دارد.
          </AppText>
          <Button label="بازگشت" variant="outline" onPress={() => router.back()} />
        </Card>
      </View>
    );
  }

  const discountRate = DURATION_DISCOUNTS[duration] ?? 0;
  const monthsMultiplier = parseInt(duration, 10) || 1;

  return (
    <View style={{ flex: 1, backgroundColor: theme.colors.bg }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + theme.spacing.lg,
          paddingBottom: insets.bottom + theme.spacing["3xl"],
          paddingHorizontal: theme.spacing.xl,
          gap: theme.spacing.lg,
        }}
        showsVerticalScrollIndicator={false}
      >
        <Button
          label="بازگشت"
          variant="ghost"
          size="sm"
          icon={ArrowRight}
          iconPosition="start"
          onPress={() => router.back()}
          style={{ alignSelf: "flex-start" }}
        />

        <View style={{ gap: 4 }}>
          <PageTitle>طرح‌ها و اشتراک‌ها</PageTitle>
          <AppText variant="caption" tone="secondary">
            ارتقای فضای کاری، دسترسی نامحدود به شاگردان و امکانات هوشمند
          </AppText>
        </View>

        {/* Current Subscription Card */}
        {subscription ? (
          <Card style={{ gap: 10 }}>
            <SectionHeader
              title="وضعیت اشتراک فعلی"
              icon={<Zap size={18} color={theme.colors.brandInk} strokeWidth={2} />}
            />
            <Divider />
            <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
              <View style={{ gap: 2 }}>
                <AppText variant="subtitle" weight="bold">
                  {subscription.plan?.name_fa || subscription.plan?.name_en || "طرح پایه"}
                </AppText>
                {subscription.ends_at ? (
                  <AppText variant="caption" tone="muted">
                    انقضا: {formatJalaliDate(subscription.ends_at, { format: "medium" })}
                  </AppText>
                ) : null}
              </View>
              <Badge
                label={subscription.is_active ? "فعال" : "منقضی شده"}
                tone={subscription.is_active ? "success" : "warning"}
              />
            </View>

            <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
              <StatTile
                label="اعتبار باقی‌مانده"
                value={`${toPersianDigits(Math.max(0, subscription.days_remaining || 0))} روز`}
                tone="brand"
              />
              <StatTile
                label="ظرفیت شاگردان"
                value={
                  subscription.seats_limit
                    ? `${toPersianDigits(subscription.seats_used || 0)} از ${toPersianDigits(subscription.seats_limit)}`
                    : "نامحدود"
                }
              />
            </View>
          </Card>
        ) : null}

        {/* Duration Selector */}
        <View style={{ gap: 8 }}>
          <AppText variant="caption" weight="semibold" tone="secondary">
            دوره پرداخت اشتراک
          </AppText>
          <SegmentedTabs
            value={duration}
            onChange={(val) => setDuration(val)}
            options={DURATION_OPTIONS}
          />
        </View>

        {/* Plans List */}
        {plansQuery.isLoading ? (
          <SkeletonCard rows={5} />
        ) : plansQuery.isError ? (
          <ErrorState message="طرح‌های اشتراک بارگذاری نشد." onRetry={() => void plansQuery.refetch()} />
        ) : (
          <View style={{ gap: theme.spacing.md }}>
            <SectionHeader title="طرح‌های در دسترس" />
            {plans.map((plan: BillingPlan) => {
              const basePrice = plan.monthly_price * monthsMultiplier;
              const finalPrice = Math.round(basePrice * (1 - discountRate));
              const isCheckingOut = checkout.isPending && selectedPlan === plan.slug;

              return (
                <Card
                  key={plan.slug}
                  style={{
                    gap: theme.spacing.md,
                    borderColor: plan.is_trial ? theme.colors.border : theme.colors.brandInk,
                  }}
                >
                  <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center" }}>
                    <View style={{ gap: 2 }}>
                      <AppText variant="subtitle" weight="bold">
                        {plan.name_fa || plan.name_en}
                      </AppText>
                      <AppText variant="caption" tone="secondary">
                        {plan.description_fa || plan.description_en}
                      </AppText>
                    </View>
                    {plan.is_trial ? (
                      <Badge label="آزمایشی" tone="info" />
                    ) : (
                      <Badge label="پرفروش" tone="primary" icon={<Sparkles size={12} color={theme.colors.brandInk} />} />
                    )}
                  </View>

                  <Divider />

                  {/* Price display */}
                  <View style={{ flexDirection: "row", alignItems: "baseline", gap: 6 }}>
                    <AppText variant="display" weight="extrabold" numeric>
                      {finalPrice === 0 ? "رایگان" : toPersianDigits(finalPrice.toLocaleString())}
                    </AppText>
                    {finalPrice > 0 ? (
                      <AppText variant="caption" tone="muted">
                        تومان / {DURATION_OPTIONS.find((d) => d.key === duration)?.label}
                      </AppText>
                    ) : null}
                  </View>

                  {/* Features */}
                  <View style={{ gap: 6 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Check size={14} color={theme.colors.success} strokeWidth={2.5} />
                      <AppText variant="caption" tone="primary">
                        {plan.is_unlimited
                          ? "ظرفیت ورزشکار نامحدود"
                          : `ظرفیت تا ${toPersianDigits(plan.maximum_users || 0)} ورزشکار`}
                      </AppText>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Check size={14} color={theme.colors.success} strokeWidth={2.5} />
                      <AppText variant="caption" tone="primary">
                        برنامه‌نویسی پیشرفته تمرین و تغذیه
                      </AppText>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <Check size={14} color={theme.colors.success} strokeWidth={2.5} />
                      <AppText variant="caption" tone="primary">
                        پایش پیشرفت، سنجش‌های بدن و ثبت تصاویر
                      </AppText>
                    </View>
                  </View>

                  <Button
                    label={finalPrice === 0 ? "شروع دوره رایگان" : "تمدید و پرداخت آنلاین"}
                    variant={plan.is_trial ? "secondary" : "primary"}
                    icon={CreditCard}
                    loading={isCheckingOut}
                    onPress={() => checkout.mutate(plan.slug)}
                    fullWidth
                    size="md"
                  />
                </Card>
              );
            })}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
