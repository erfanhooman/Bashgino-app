/**
 * Offline copy — one source of truth for the strings the card pins.
 *
 * The Persian sentence is the web client's `offlineNotice` value, copied
 * byte-for-byte (including the four ZWNJs). The English sentence is its mirror
 * from the same translation entry. The snackbar must show both: the product is
 * Persian-first, but an exact bilingual string is what the spec asserts against.
 */
export const OFFLINE_SAVE_MESSAGE_FA =
  "شما در حالت آفلاین هستید. تمرین\u200cها به\u200cصورت محلی ذخیره شده و پس از اتصال مجدد به\u200cصورت خودکار همگام می\u200cشوند.";

export const OFFLINE_SAVE_MESSAGE_EN =
  "You are currently offline. Workouts are buffered locally and will sync atomically upon reconnecting.";

/** The exact snackbar payload: Persian first, English mirror on the next line. */
export const OFFLINE_SAVE_MESSAGE = `${OFFLINE_SAVE_MESSAGE_FA}\n${OFFLINE_SAVE_MESSAGE_EN}`;

/** A buffered workout that could not be sent yet. */
export const OFFLINE_QUEUED_LABEL = "در صف ارسال";

/** Shown once a queued workout actually reached the server. */
export const OFFLINE_SYNCED_MESSAGE = "جلسه ذخیره‌شده آفلاین ارسال شد.";

/** The pack exists but its snapshot is older than the stale threshold. */
export const OFFLINE_PACK_STALE_MESSAGE =
  "این نسخه آفلاین قدیمی است. برای دریافت برنامه تازه به اینترنت وصل شوید.";

/** Present while the screen is rendering the stored pack instead of the API. */
export const OFFLINE_BADGE = "آفلاین";

/** Where the visible data came from, next to the badge. */
export const OFFLINE_PACK_SOURCE = "بسته ذخیره‌شده";

export const ONLINE_BADGE = "آنلاین";
