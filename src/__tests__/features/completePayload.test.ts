/**
 * Card #51 — the complete/ body builder.
 *
 * The runner is not the place to prove this: the wire contract is exactly what
 * goes into the outbox and into `complete/`, so pin the shape here, including
 * the rule that `0` and out-of-range values contribute no `duration_minutes`
 * key at all (the API derives the length instead).
 */
import { buildCompleteWorkoutPayload } from "@/features/workout/completePayload";

const sets = [
  {
    exercise_id: "ex-1",
    set_number: 1,
    actual_reps: 10,
    actual_weight_kg: 42.5,
    actual_duration_seconds: null,
    is_completed: true,
  },
];

function build(durationMinutes: number | null, notes?: string | null) {
  return buildCompleteWorkoutPayload({
    clientSessionUuid: "uuid-1",
    planDayId: "day-1",
    startedAt: "2026-11-26T10:00:00.000Z",
    completedAt: "2026-11-26T10:45:00.000Z",
    durationMinutes,
    notes,
    sets,
  });
}

describe("card #51 · complete/ payload", () => {
  it("sends the typed minutes verbatim", () => {
    expect(build(45).duration_minutes).toBe(45);
    expect(build(1440).duration_minutes).toBe(1440);
  });

  it("omits the key for empty, zero and out-of-range values", () => {
    // 0 is a 400 on the API; empty means "derive from the timestamps".
    for (const value of [null, 0, 1441, -5]) {
      expect(build(value)).not.toHaveProperty("duration_minutes");
    }
  });

  it("keeps the rest of the contract intact", () => {
    expect(build(45, "  ست آخر سنگین بود  ")).toEqual({
      client_session_uuid: "uuid-1",
      plan_day_id: "day-1",
      started_at: "2026-11-26T10:00:00.000Z",
      completed_at: "2026-11-26T10:45:00.000Z",
      duration_minutes: 45,
      client_notes: "ست آخر سنگین بود",
      sets,
    });
    // An empty note is absent on the wire (`undefined` is dropped by
    // JSON.stringify), never an empty string.
    expect(build(null, "   ").client_notes).toBeUndefined();
  });
});
