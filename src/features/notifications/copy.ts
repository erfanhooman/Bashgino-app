import { APP_LOCALES } from "@/i18n/direction";

/**
 * Inbox copy, shared shape for fa/en.
 *
 * The `fa` strings are the web client's notification-centre copy verbatim
 * (`frontend/src/app/notifications/page.tsx`), so a user moving between the two
 * clients reads the same product. The web page itself has no English variant
 * (its strings are hardcoded Persian); the `en` table is the direct translation
 * kept here so an English app locale can be added without a second copy hunt.
 */
export interface NotificationCopy {
  back: string;
  title: string;
  subtitle: string;
  unreadCount: (count: number) => string;
  allRead: string;
  markAll: string;
  emptyTitle: string;
  emptyDescription: string;
  details: string;
  loadMore: string;
  loadingMore: string;
  error: string;
  pushDeniedTitle: string;
  pushDeniedBody: string;
}

export const notificationCopy = {
  fa: {
    back: "بازگشت",
    title: "اعلان‌ها و رویدادهای سامانه",
    subtitle: "پیام‌های درون‌برنامه‌ای همگام با عملیات مربی و وضعیت تمرینات",
    unreadCount: (count: number) => `${count} اعلان خوانده‌نشده`,
    allRead: "همه خوانده شده‌اند",
    markAll: "علامت‌گذاری همه به عنوان خوانده شده",
    emptyTitle: "هیچ اعلانی در صندوق ورودی شما وجود ندارد.",
    emptyDescription: "خبرهای برنامه‌ها، بازخورد مربی و وضعیت اشتراک اینجا نمایش داده می‌شود.",
    details: "مشاهده جزئیات",
    loadMore: "نمایش اعلان‌های بیشتر",
    loadingMore: "در حال بارگذاری…",
    error: "اعلان‌ها بارگذاری نشد.",
    pushDeniedTitle: "اعلان‌های فوری روی این گوشی خاموش است",
    pushDeniedBody:
      "صندوق پیام‌ها کامل کار می‌کند. برای دریافت اعلان روی گوشی، دسترسی اعلان باشگینو را در تنظیمات دستگاه روشن کنید.",
  },
  en: {
    back: "Back",
    title: "Notifications & system events",
    subtitle: "In-app messages synced with coaching actions and workout status",
    unreadCount: (count: number) => `${count} unread`,
    allRead: "All caught up",
    markAll: "Mark all as read",
    emptyTitle: "There are no notifications in your inbox.",
    emptyDescription: "Plan updates, coach feedback and subscription status appear here.",
    details: "View details",
    loadMore: "Show more notifications",
    loadingMore: "Loading…",
    error: "Notifications could not be loaded.",
    pushDeniedTitle: "Push notifications are off on this phone",
    pushDeniedBody:
      "The inbox still works. To receive alerts, allow notifications for Bashgino in your device settings.",
  },
} as const satisfies Record<"fa" | "en", NotificationCopy>;

/**
 * Select by the app's supported locales, never the raw device language: the
 * shell is forced RTL/Persian (`app.json` → `supportedLocales: ["fa"]`), so an
 * English phone must still read the Persian inbox. When "en" is added to
 * `APP_LOCALES`, this table is already key-complete.
 */
export function notificationCopyFor(
  languageCode: string | null | undefined,
  supportedLocales: readonly string[] = APP_LOCALES,
): NotificationCopy {
  const base = languageCode?.toLowerCase().split("-")[0] ?? "";
  const englishShipped =
    base === "en" && supportedLocales.some((locale) => locale.toLowerCase() === "en");
  return englishShipped ? notificationCopy.en : notificationCopy.fa;
}
