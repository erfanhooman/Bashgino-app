/**
 * Card #51 — the manual-duration rules shared by the finish card, the history
 * editor and the outbox.
 *
 * Pinned here: empty is `null` (derive) and never 0, the 1..1440 window, the
 * stepper's edge behaviour, and the rule that a hand-logged value beats the
 * stopwatch delta while "unknown" stays null (rendered as an em-dash, not ۰).
 */
import {
  MANUAL_DURATION_MAX,
  MANUAL_DURATION_MIN,
  MANUAL_DURATION_RANGE_MESSAGE,
  manualDurationError,
  manualDurationPayload,
  parseManualDurationInput,
  sessionDurationSeconds,
  stepManualDuration,
} from "@/features/workout/manualDuration";
import { toAsciiDigits } from "@bashgino/domain";

describe("card #51 · manual duration", () => {
  it("parses Latin and Persian digits and keeps empty as null, never 0", () => {
    expect(parseManualDurationInput("")).toBeNull();
    expect(parseManualDurationInput("   ")).toBeNull();
    expect(parseManualDurationInput("abc")).toBeNull();
    expect(parseManualDurationInput("0")).toBe(0);
    expect(parseManualDurationInput("45")).toBe(45);
    expect(parseManualDurationInput("۴۵")).toBe(45);
    expect(parseManualDurationInput("٤٥")).toBe(45);
    // Paste noise is stripped; the field is capped at four digits (1440).
    expect(parseManualDurationInput("4 5 دقیقه")).toBe(45);
    expect(parseManualDurationInput("12345")).toBe(1234);
    expect(toAsciiDigits("۱۲۳")).toBe("123");
  });

  it("accepts only whole minutes inside the API's 1..1440 window", () => {
    expect(manualDurationError(null)).toBeNull();
    expect(manualDurationError(MANUAL_DURATION_MIN)).toBeNull();
    expect(manualDurationError(MANUAL_DURATION_MAX)).toBeNull();
    expect(manualDurationError(0)).not.toBeNull();
    expect(manualDurationError(MANUAL_DURATION_MAX + 1)).not.toBeNull();
    expect(manualDurationError(12.5)).not.toBeNull();
    // The message is Persian-first, with Persian numerals.
    expect(manualDurationError(0)).toContain("۱۴۴۰");
    // Byte-identical to the web client's fa range message (parity pin).
    expect(manualDurationError(0)).toBe(MANUAL_DURATION_RANGE_MESSAGE);
    expect(MANUAL_DURATION_RANGE_MESSAGE).toBe("مدت باید بین ۱ تا ۱۴۴۰ دقیقه باشد.");
  });

  it("omits the key for empty and invalid values so a 0 never reaches the API", () => {
    expect(manualDurationPayload(null)).toEqual({});
    expect(manualDurationPayload(0)).toEqual({});
    expect(manualDurationPayload(5000)).toEqual({});
    expect(manualDurationPayload(45)).toEqual({ duration_minutes: 45 });
    expect(manualDurationPayload(1440)).toEqual({ duration_minutes: 1440 });
  });

  it("steps by five minutes, never below 1, and − from empty stays auto", () => {
    expect(stepManualDuration(null, 1)).toBe(5);
    expect(stepManualDuration(null, -1)).toBeNull();
    expect(stepManualDuration(45, 1)).toBe(50);
    expect(stepManualDuration(45, -1)).toBe(40);
    expect(stepManualDuration(3, -1)).toBe(1);
    expect(stepManualDuration(MANUAL_DURATION_MAX, 1)).toBe(MANUAL_DURATION_MAX);
  });

  it("prefers the hand-logged length and treats unknown as null (em-dash)", () => {
    expect(sessionDurationSeconds({ duration_minutes: 50, duration_seconds: 3000 })).toBe(3000);
    // A hand-logged value wins even when the wall-clock delta disagrees.
    expect(sessionDurationSeconds({ duration_minutes: 50, duration_seconds: 60 })).toBe(3000);
    expect(sessionDurationSeconds({ duration_minutes: null, duration_seconds: 2700 })).toBe(2700);
    // duration_minutes: null + no derived length = unknown, not 0.
    expect(sessionDurationSeconds({ duration_minutes: null, duration_seconds: null })).toBeNull();
    expect(sessionDurationSeconds({ duration_minutes: 0, duration_seconds: 0 })).toBeNull();
  });
});
