import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { ArrowRight, FileText, ShieldCheck } from "lucide-react-native";
import { ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Brand } from "@/components/Brand";
import { Button } from "@/components/ui/button";
import { SkeletonCard } from "@/components/ui/layout";
import { Badge, Card, Divider } from "@/components/ui/surface";
import { AppText, PageTitle } from "@/components/ui/text";
import * as api from "@/services/api/endpoints";
import { useTheme } from "@/theme";
import { formatJalaliDate } from "@bashgino/domain";

const FALLBACK_SECTIONS = [
  {
    title: "۱. شرایط عضویت و حساب کاربری",
    body: "استفاده از خدمات باشگینو مستلزم ثبت‌نام با شماره تلفن همراه معتبر و حفظ محرمانگی رمز عبور است. مسئولیت کلیه فعالیت‌هایی که تحت حساب کاربری شما انجام می‌گیرد بر عهده صاحب حساب است.",
  },
  {
    title: "۲. مسئولیت‌های پزشکی و سلامت بدنی",
    body: "برنامه‌های ورزشی و تغذیه‌ای ارائه‌شده جنبه مشورتی و تمرینی داشته و جایگزین توصیه‌های تخصصی پزشکی یا درمانی نیستند. ورزشکار موظف است قبل از شروع هرگونه برنامه سنگین ورزشی از سلامت جسمانی خود اطمینان حاصل کند.",
  },
  {
    title: "۳. حریم خصوصی و تصاویر پیشرفت",
    body: "تصاویر بارگذاری‌شده توسط ورزشکار و یادداشت‌های مربیان به صورت کاملاً رمزنگاری‌شده و محرمانه نگهداری شده و صرفاً در دسترس مربی مسئول و مدیریت مجموعه ورزشی قرار می‌گیرد.",
  },
  {
    title: "۴. حقوق مالکیت معنوی برنامه‌ها",
    body: "طراحی برنامه‌های تمرینی، الگوهای حرکتی و رژیم‌های غذایی طراحی‌شده توسط مربیان در پلتفرم، متعلق به تولیدکننده و مجموعه مربوطه بوده و هرگونه بازنشر بدون مجوز ممنوع است.",
  },
  {
    title: "۵. تعهدات مربیان و مدیران باشگاه",
    body: "مربیان متعهد می‌شوند راهنمایی‌ها و بارهای تمرینی را متناسب با سطح توانایی و سوابق آسیب‌دیدگی ورزشکاران تنظیم نمایند و به اصول اخلاق حرفه‌ای پایبند باشند.",
  },
];

/**
 * Terms and Conditions Screen.
 *
 * Dedicated in-app reader for platform terms of service and privacy agreements.
 */
export default function TermsScreen() {
  const theme = useTheme();
  const insets = useSafeAreaInsets();

  const query = useQuery({
    queryKey: ["platform-terms"],
    queryFn: () => api.getTerms(),
    staleTime: 60 * 60_000,
  });

  const terms = query.data;
  const sections = terms?.sections?.length ? terms.sections : FALLBACK_SECTIONS;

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

        <Brand size={40} showWordmark={false} />

        <View style={{ gap: 6 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <FileText size={22} color={theme.colors.brandInk} strokeWidth={2} />
            <PageTitle>شرایط و ضوابط باشگینو</PageTitle>
          </View>
          <View style={{ flexDirection: "row", gap: 8, alignItems: "center" }}>
            <Badge label={`نسخه ${terms?.version ?? "۱.۰"}`} tone="primary" />
            {terms?.effective_date ? (
              <AppText variant="caption" tone="muted">
                تاریخ اجرا: {formatJalaliDate(terms.effective_date, { format: "medium" })}
              </AppText>
            ) : null}
          </View>
        </View>

        <Card
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 10,
            backgroundColor: theme.colors.primarySubtle,
            borderColor: theme.colors.selected,
          }}
        >
          <ShieldCheck size={20} color={theme.colors.brandInk} strokeWidth={2} />
          <AppText variant="caption" tone="primary" style={{ flex: 1 }}>
            ثبت‌نام و فعالیت در سامانه‌ی باشگینو به منزله پذیرش و موافقت با کلیه بندهای این سند است.
          </AppText>
        </Card>

        {query.isLoading ? (
          <SkeletonCard rows={6} />
        ) : (
          <View style={{ gap: theme.spacing.md }}>
            {sections.map((section, idx) => (
              <Card key={idx} style={{ gap: 6 }}>
                <AppText variant="subtitle" weight="bold">
                  {section.title}
                </AppText>
                <Divider />
                <AppText variant="body" tone="secondary" style={{ lineHeight: 24 }}>
                  {section.body}
                </AppText>
              </Card>
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  );
}
