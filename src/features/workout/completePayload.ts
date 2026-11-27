/**
 * Card #51 — the exact body of `POST /workout-sessions/complete/`.
 *
 * Kept out of the screen so the payload contract is testable without mounting
 * Expo Router: the manual length is optional (omitted = the server derives it),
 * `0` never reaches the wire, and an empty note is omitted rather than sent as
 * an empty string.
 */
import type { CompleteWorkoutPayload } from "@bashgino/types";

import { manualDurationPayload, type ManualDuration } from "./manualDuration";

export interface CompleteWorkoutPayloadInput {
  clientSessionUuid: string;
  planDayId: string | null;
  startedAt: string;
  completedAt: string;
  durationMinutes: ManualDuration;
  notes?: string | null;
  sets: CompleteWorkoutPayload["sets"];
}

export function buildCompleteWorkoutPayload(
  input: CompleteWorkoutPayloadInput,
): CompleteWorkoutPayload {
  return {
    client_session_uuid: input.clientSessionUuid,
    plan_day_id: input.planDayId,
    started_at: input.startedAt,
    completed_at: input.completedAt,
    // Empty/invalid contributes no key at all: the API derives the length from
    // the timestamps, and `0` would be a 400 (card #51).
    ...manualDurationPayload(input.durationMinutes),
    client_notes: input.notes?.trim() || undefined,
    sets: input.sets,
  };
}
