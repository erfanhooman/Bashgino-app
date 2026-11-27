import { resolveTrialGate, trialActivationErrorCopy } from "@/features/billing/trialGate";
import { ApiError } from "@/services/api/client";
import { trialBlockedMessage } from "@/services/api/endpoints";

/**
 * Cards #72/#50 — the billing screen reads the server's `trial_eligibility`
 * verdict and only translates it. The authority stays server-side; this pins
 * the translation so no raw code (or a wrong message) ever reaches the UI.
 */
describe("trialBlockedMessage", () => {
  it("names the used trial for the phone that already claimed it", () => {
    expect(trialBlockedMessage("TRIAL_ALREADY_USED")).toContain("قبلاً استفاده شده");
  });

  it("asks for phone verification when the number is unverified", () => {
    expect(trialBlockedMessage("TRIAL_PHONE_UNVERIFIED")).toContain("تأیید کنید");
  });

  it("falls back to a neutral unavailable line for unknown reasons", () => {
    for (const reason of [undefined, null, "SOMETHING_NEW", ""]) {
      const message = trialBlockedMessage(reason);
      expect(message).toContain("در دسترس نیست");
      expect(message).not.toContain("SOMETHING_NEW");
    }
  });
});

describe("resolveTrialGate", () => {
  it("turns the phone-scoped eligibility verdict into a pre-click hint", () => {
    const gate = resolveTrialGate({
      trial_eligibility: { eligible: false, reason: "TRIAL_ALREADY_USED" },
    });
    expect(gate.available).toBe(false);
    expect(gate.reason).toBe("TRIAL_ALREADY_USED");
    expect(gate.hint).toContain("قبلاً استفاده شده");
  });

  it("lets the detailed eligibility field win over the legacy flag", () => {
    const gate = resolveTrialGate({
      trial_available: false,
      trial_eligibility: { eligible: true, reason: "" },
    });
    expect(gate.available).toBe(true);
    expect(gate.hint).toBeNull();
  });

  it("falls back to the subscription verdict while the plans payload is missing", () => {
    const gate = resolveTrialGate(undefined, {
      trial_available: false,
      trial_reason: "TRIAL_PHONE_UNVERIFIED",
    });
    expect(gate.available).toBe(false);
    expect(gate.hint).toContain("تأیید کنید");
  });

  it("does not override an explicit plans verdict with the subscription", () => {
    const gate = resolveTrialGate(
      { trial_eligibility: { eligible: true, reason: "" } },
      { trial_available: false, trial_reason: "TRIAL_ALREADY_USED" },
    );
    expect(gate.available).toBe(true);
  });

  it("defaults to available while no server verdict has loaded", () => {
    const gate = resolveTrialGate(undefined, null);
    expect(gate.available).toBe(true);
    expect(gate.hint).toBeNull();
  });
});

describe("trialActivationErrorCopy", () => {
  it("surfaces the server's 409 message verbatim, not the switch translation", () => {
    const serverCopy =
      "دوره آزمایشی رایگان برای این شماره موبایل قبلاً استفاده شده است. برای ادامه یک پلن خریداری کنید.";
    const err = new ApiError(serverCopy, 409, "TRIAL_ALREADY_USED");
    expect(trialActivationErrorCopy(err)).toBe(serverCopy);
  });

  it("falls back to Persian copy for a non-API failure", () => {
    expect(trialActivationErrorCopy(new Error("boom"))).toContain("ناموفق");
  });
});
