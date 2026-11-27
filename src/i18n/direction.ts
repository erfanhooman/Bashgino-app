import { useLocales, type Locale } from "expo-localization";

/**
 * Direction of the app's copy, resolved per subtree.
 *
 * The native shell is already RTL (`app.json` → `expo-localization` with
 * `forcesRTL: true`), so the device locale alone cannot decide a subtree's
 * direction: on an English phone the shell still renders RTL, and a filter row
 * that followed the device would put its leading icon on the wrong edge.
 * Direction therefore follows the locale the app actually ships — the first
 * device locale in `APP_LOCALES`, falling back to the default app locale.
 *
 * Adding "en" to `APP_LOCALES` (and to `app.json`'s `supportedLocales`) is all it
 * takes for English devices to lay out LTR.
 */

/** Must mirror `app.json` → `expo-localization` plugin `supportedLocales`. */
export const APP_LOCALES = ["fa"] as const satisfies readonly string[];

export type AppLocale = (typeof APP_LOCALES)[number];
export type LayoutDirection = "rtl" | "ltr";

const DEFAULT_APP_LOCALE: AppLocale = "fa";

export const APP_LOCALE_DIRECTION: Record<AppLocale, LayoutDirection> = {
  fa: "rtl",
};

type LocaleDirection = Pick<Locale, "languageCode" | "textDirection">;

function isAppLocale(code: string | null): code is AppLocale {
  return code !== null && (APP_LOCALES as readonly string[]).includes(code);
}

/**
 * Pure resolver so the mapping is testable without a device.
 *
 * The direction comes from the locale's own `textDirection` rather than a
 * hand-written RTL language list, which is why `useLocales()` is the source.
 */
export function resolveLayoutDirection(locales: readonly LocaleDirection[]): LayoutDirection {
  const supported = locales.find((locale) => isAppLocale(locale.languageCode));
  if (!supported) return APP_LOCALE_DIRECTION[DEFAULT_APP_LOCALE];
  return supported.textDirection === "rtl" ? "rtl" : "ltr";
}

/** Direction the current app locale lays out in (reactive to OS locale changes). */
export function useLayoutDirection(): LayoutDirection {
  const locales = useLocales();
  return resolveLayoutDirection(locales);
}
