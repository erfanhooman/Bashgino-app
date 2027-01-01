/**
 * T7 — the offline submission outbox.
 *
 * The card's Option B is only safe if the client keeps the exact payload and
 * the exact UUID until the server acknowledges it. These tests pin the three
 * load-bearing properties:
 *   1. enqueue dedupes by `client_session_uuid` (double tap ≠ double POST);
 *   2. a successful flush posts once, removes the row, and a second flush is a
 *      no-op (the same-UUID retry the backend answers with 200 + duplicate);
 *   3. no connection never calls the API and never drops or "fails" the row.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { onlineManager } from "@tanstack/react-query";

import type { CompleteWorkoutPayload } from "@bashgino/types";

import { ApiError } from "@/services/api/client";
import { completeWorkout } from "@/services/api/endpoints";
import {
  OUTBOX_STORAGE_KEY,
  clearWorkoutOutbox,
  countWorkoutOutbox,
  enqueueWorkoutSubmission,
  flushWorkoutOutbox,
  readWorkoutOutbox,
} from "@/services/offline/outbox";

jest.mock("@/services/api/endpoints", () => ({
  completeWorkout: jest.fn(),
}));

const mockedComplete = jest.mocked(completeWorkout);

function payload(
  uuid = "uuid-1",
  extra: Partial<CompleteWorkoutPayload> = {},
): CompleteWorkoutPayload {
  return {
    client_session_uuid: uuid,
    plan_day_id: "day-1",
    started_at: "2026-11-26T10:00:00.000Z",
    completed_at: "2026-11-26T10:40:00.000Z",
    duration_minutes: 50,
    client_notes: "ست آخر سنگین بود",
    sets: [
      {
        exercise_id: "ex-1",
        set_number: 1,
        actual_reps: 10,
        actual_weight_kg: 42.5,
        actual_duration_seconds: null,
        is_completed: true,
      },
    ],
    ...extra,
  };
}

/** The same payload without the optional manual length (the "derive" case). */
function payloadWithoutDuration(uuid = "uuid-1"): CompleteWorkoutPayload {
  const value = payload(uuid);
  delete value.duration_minutes;
  return value;
}

beforeEach(async () => {
  await AsyncStorage.clear();
  jest.clearAllMocks();
  onlineManager.setOnline(true);
});

afterEach(() => {
  onlineManager.setOnline(true);
});

describe("T7 · offline submission outbox", () => {
  it("dedupes by client_session_uuid and writes the exact payload", async () => {
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload() });
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload() });

    const entries = await readWorkoutOutbox();
    expect(entries).toHaveLength(1);
    expect(entries[0]?.clientSessionUuid).toBe("uuid-1");
    expect(entries[0]?.orgId).toBe("org-1");
    expect(entries[0]?.payload).toEqual(payload());
  });

  it("flushes once, removes the row, and a second flush posts nothing", async () => {
    mockedComplete.mockResolvedValue({} as never);
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload() });

    const first = await flushWorkoutOutbox();
    expect(first).toEqual({ synced: 1, pending: 0, offline: false });
    expect(mockedComplete).toHaveBeenCalledTimes(1);
    expect(mockedComplete).toHaveBeenCalledWith("org-1", payload());
    expect(await countWorkoutOutbox()).toBe(0);

    // Same UUID, second flush: the queue is empty, so there is no retry at all.
    const second = await flushWorkoutOutbox();
    expect(second).toEqual({ synced: 0, pending: 0, offline: false });
    expect(mockedComplete).toHaveBeenCalledTimes(1);
  });

  it("does not call the API or drop the row while offline", async () => {
    onlineManager.setOnline(false);
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload() });

    const result = await flushWorkoutOutbox();

    expect(result).toEqual({ synced: 0, pending: 1, offline: true });
    expect(mockedComplete).not.toHaveBeenCalled();
    expect(await countWorkoutOutbox()).toBe(1);
  });

  it("keeps the row and reports offline when the connection dies mid-flush", async () => {
    mockedComplete.mockRejectedValue(new ApiError("network", 0, "NETWORK_ERROR"));
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload() });

    const result = await flushWorkoutOutbox();

    expect(result.offline).toBe(true);
    expect(result.synced).toBe(0);
    expect(result.pending).toBe(1);
    const [entry] = await readWorkoutOutbox();
    expect(entry?.attempts).toBe(1);
    expect(entry?.payload.client_session_uuid).toBe("uuid-1");
  });

  it("never marks a row failed on a 4xx — it stays queued", async () => {
    mockedComplete.mockRejectedValue(new ApiError("bad request", 400));
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload() });

    const result = await flushWorkoutOutbox();

    expect(result.offline).toBe(false);
    expect(result.pending).toBe(1);
    expect(await countWorkoutOutbox()).toBe(1);
  });

  it("clears the queue on logout", async () => {
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload() });
    await clearWorkoutOutbox();
    expect(await countWorkoutOutbox()).toBe(0);
  });

  // ── Card #51 · duration_minutes must survive the allowlist ──────────────
  //
  // The sanitizer rebuilds the payload field by field; anything it does not
  // explicitly copy is stripped on the next read. That is exactly how the
  // manual length was being lost between the finish card and the flush (F5).

  it("round-trips a hand-logged duration through storage and the flush", async () => {
    mockedComplete.mockResolvedValue({} as never);
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload("uuid-d", { duration_minutes: 75 }) });

    const [entry] = await readWorkoutOutbox();
    expect(entry?.payload.duration_minutes).toBe(75);

    await flushWorkoutOutbox();
    expect(mockedComplete).toHaveBeenCalledWith(
      "org-1",
      expect.objectContaining({ client_session_uuid: "uuid-d", duration_minutes: 75 }),
    );
  });

  it("keeps an explicit null duration (the server derives it)", async () => {
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload("uuid-null", { duration_minutes: null }) });

    const [entry] = await readWorkoutOutbox();
    expect(entry?.payload).toHaveProperty("duration_minutes", null);
  });

  it("leaves the key absent when the runner never typed a duration", async () => {
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payloadWithoutDuration("uuid-absent") });

    const [entry] = await readWorkoutOutbox();
    expect(entry?.payload).not.toHaveProperty("duration_minutes");
  });

  it("drops an out-of-contract duration but still posts the workout", async () => {
    mockedComplete.mockResolvedValue({} as never);
    await enqueueWorkoutSubmission({ orgId: "org-1", payload: payload("uuid-zero", { duration_minutes: 0 }) });

    const [entry] = await readWorkoutOutbox();
    // 0 (and 1441) is a 400 for the API; replaying it would wedge the queue.
    expect(entry?.payload).not.toHaveProperty("duration_minutes");

    await flushWorkoutOutbox();
    expect(mockedComplete).toHaveBeenCalledWith(
      "org-1",
      expect.not.objectContaining({ duration_minutes: expect.anything() }),
    );
  });

  it("still strips keys that are not allowlisted (the sanitizer stays closed)", async () => {
    const document = {
      v: 1,
      entries: [
        {
          v: 1,
          clientSessionUuid: "uuid-evil",
          orgId: "org-1",
          payload: {
            client_session_uuid: "uuid-evil",
            plan_day_id: "day-1",
            started_at: "2026-11-26T10:00:00.000Z",
            duration_minutes: 30,
            injected: "not-a-field",
            sets: [
              {
                exercise_id: "ex-1",
                set_number: 1,
                actual_reps: 8,
                is_completed: true,
                injected: "nope",
              },
            ],
          },
          queuedAt: "2026-11-26T10:40:00.000Z",
          attempts: 0,
          lastAttemptAt: null,
        },
      ],
    };
    await AsyncStorage.setItem(OUTBOX_STORAGE_KEY, JSON.stringify(document));

    const [entry] = await readWorkoutOutbox();
    expect(entry?.payload).not.toHaveProperty("injected");
    expect(entry?.payload.sets[0]).not.toHaveProperty("injected");
    expect(entry?.payload.duration_minutes).toBe(30);
  });
});
