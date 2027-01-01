/**
 * Card #52 — the coach's session-history wire contract.
 *
 * The backend's `_client_for_request` reads `client_id`, verifies the coach is
 * assigned to that trainee, and returns 403 otherwise. It does not read
 * `client`. Sending the wrong name was silently ignored and rendered an empty
 * dossier timeline for every coach, so this pins the exact query string.
 */
import type { WorkoutSessionSummary } from "@bashgino/types";

import { apiRequest } from "@/services/api/client";
import { getWorkoutSessions } from "@/services/api/endpoints";

jest.mock("@/services/api/client", () => ({
  apiRequest: jest.fn(),
}));

const mockedRequest = apiRequest as unknown as jest.Mock;

function session(id: string): WorkoutSessionSummary {
  return {
    id,
    client_profile: "client-1",
    plan_day_id: null,
    plan_day_name: "روز سینه",
    plan_name: "قدرتی",
    started_at: "2026-11-26T08:00:00Z",
    completed_at: "2026-11-26T09:00:00Z",
    status: "COMPLETED",
    client_notes: null,
    set_count: 9,
    completed_set_count: 9,
    exercise_count: 3,
    duration_minutes: 60,
    duration_seconds: 3600,
    total_volume_kg: 1200,
  };
}

beforeEach(() => {
  jest.clearAllMocks();
});

describe("card #52 · coach-scoped workout sessions", () => {
  it("scopes a coach's dossier with client_id, never `client`", async () => {
    mockedRequest.mockResolvedValueOnce({ count: 1, results: [session("s-1")] });

    const rows = await getWorkoutSessions("org-1", { clientId: "client-1" });

    expect(mockedRequest).toHaveBeenCalledWith(
      "/api/v1/workout-sessions/?client_id=client-1",
      { orgId: "org-1" },
    );
    expect(mockedRequest.mock.calls[0]?.[0]).not.toMatch(/[?&]client=/);
    expect(rows.map((row) => row.id)).toEqual(["s-1"]);
  });

  it("keeps limit and the client filter in the backend's names", async () => {
    mockedRequest.mockResolvedValueOnce({ count: 0, results: [] });

    await getWorkoutSessions("org-1", { limit: 30, clientId: "client-1" });

    expect(mockedRequest).toHaveBeenCalledWith(
      "/api/v1/workout-sessions/?limit=30&client_id=client-1",
      { orgId: "org-1" },
    );
  });

  it("leaves the trainee's own history unscoped", async () => {
    mockedRequest.mockResolvedValueOnce({ count: 0, results: [] });

    await getWorkoutSessions("org-1", { limit: 30 });

    expect(mockedRequest).toHaveBeenCalledWith(
      "/api/v1/workout-sessions/?limit=30",
      { orgId: "org-1" },
    );
  });
});
