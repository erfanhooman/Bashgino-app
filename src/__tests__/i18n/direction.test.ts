import { resolveLayoutDirection, type LayoutDirection } from "@/i18n/direction";

const locale = (languageCode: string, textDirection: LayoutDirection) => ({ languageCode, textDirection });

describe("resolveLayoutDirection", () => {
  it("lays Persian out RTL", () => {
    expect(resolveLayoutDirection([locale("fa", "rtl")])).toBe("rtl");
  });

  it("picks the app locale out of the device preference list", () => {
    expect(resolveLayoutDirection([locale("en", "ltr"), locale("fa", "rtl")])).toBe("rtl");
  });

  it("keeps the app's direction when the device locale is not shipped yet", () => {
    // The native shell is forced RTL, so an unsupported device locale must not
    // flip a subtree to LTR — that is the icon-on-the-wrong-edge bug.
    expect(resolveLayoutDirection([locale("en", "ltr")])).toBe("rtl");
  });

  it("falls back to the default app locale for an empty list", () => {
    expect(resolveLayoutDirection([])).toBe("rtl");
  });
});
