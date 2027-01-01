import {
  notificationCopy,
  notificationCopyFor,
} from "@/features/notifications/copy";
import { APP_LOCALES } from "@/i18n/direction";

/**
 * Card #49 / M5 — copy parity.
 *
 * `fa` is the web notification-centre copy verbatim (`frontend/src/app/
 * notifications/page.tsx`); the app ships fa today, so that is the table users
 * see. `en` must stay key-complete for the day the app locale grows.
 */
describe("notification copy parity", () => {
  it("matches the web's Persian notification-centre strings", () => {
    expect(notificationCopy.fa.title).toBe("اعلان‌ها و رویدادهای سامانه");
    expect(notificationCopy.fa.subtitle).toBe(
      "پیام‌های درون‌برنامه‌ای همگام با عملیات مربی و وضعیت تمرینات",
    );
    expect(notificationCopy.fa.markAll).toBe(
      "علامت‌گذاری همه به عنوان خوانده شده",
    );
    expect(notificationCopy.fa.emptyTitle).toBe(
      "هیچ اعلانی در صندوق ورودی شما وجود ندارد.",
    );
    expect(notificationCopy.fa.details).toBe("مشاهده جزئیات");
  });

  it("keeps fa and en key-complete", () => {
    expect(Object.keys(notificationCopy.en).sort()).toEqual(
      Object.keys(notificationCopy.fa).sort(),
    );
  });

  it("follows the app's supported locales, not the raw device language", () => {
    // The app ships fa only: an English phone still gets the Persian inbox.
    expect(APP_LOCALES).toEqual(["fa"]);
    expect(notificationCopyFor("en-US")).toBe(notificationCopy.fa);
    expect(notificationCopyFor("fa-IR")).toBe(notificationCopy.fa);
    expect(notificationCopyFor(null)).toBe(notificationCopy.fa);
    // The table is ready for the day "en" joins APP_LOCALES.
    expect(notificationCopyFor("en-US", ["fa", "en"])).toBe(notificationCopy.en);
    expect(notificationCopyFor("fa-IR", ["fa", "en"])).toBe(notificationCopy.fa);
  });
});
