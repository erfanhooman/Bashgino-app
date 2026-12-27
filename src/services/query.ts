/**
 * Server state.
 *
 * TanStack Query owns everything that comes from the API: caching, retries,
 * background refreshes and the "one screen, four requests" pattern the
 * dashboards need. Client state (session, draft edits) stays in Zustand or local
 * component state — never duplicated here.
 */
import { focusManager, QueryClient } from "@tanstack/react-query";
import { AppState, type AppStateStatus, Platform } from "react-native";

import { ApiError } from "@/services/api/client";

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Pull-to-refresh and focus refetch cover staleness; 30s keeps a tab switch
      // from re-hitting an endpoint the user just looked at.
      staleTime: 30_000,
      gcTime: 10 * 60_000,
      refetchOnWindowFocus: false,
      retry: (failureCount, error) => {
        // Client errors are decisions, not flakes: a 403 will not become a 200.
        if (error instanceof ApiError) {
          if (error.status === 401 || error.status === 403 || error.status === 404) return false;
          if (error.status >= 400 && error.status < 500) return false;
        }
        return failureCount < 2;
      },
    },
  },
});

/** Query key namespace. One place, so invalidation can never miss a surface. */
export const qk = {
  me: ["me"] as const,
  dashboard: (orgId: string | null) => ["dashboard", orgId] as const,
  clients: (orgId: string | null) => ["clients", orgId] as const,
  client: (orgId: string | null, id: string) => ["client", orgId, id] as const,
  clientSessions: (orgId: string | null, id: string) =>
    ["client-workout-sessions", orgId, id] as const,
  planTemplates: (orgId: string | null) => ["plan-templates", orgId] as const,
  planTemplate: (orgId: string | null, id: string) => ["plan-template", orgId, id] as const,
  trainingPlans: (orgId: string | null) => ["training-plans", orgId] as const,
  today: (orgId: string | null, date: string) => ["today", orgId, date] as const,
  schedule: (orgId: string | null) => ["schedule", orgId] as const,
  adherence: (orgId: string | null) => ["adherence", orgId] as const,
  workoutDay: (orgId: string | null, id: string, date?: string) => ["workout-day", orgId, id, date ?? null] as const,
  sessions: (orgId: string | null) => ["sessions", orgId] as const,
  exercises: (orgId: string | null, q: string) => ["exercises", orgId, q] as const,
  notifications: (orgId: string | null) => ["notifications", orgId] as const,
  unread: (orgId: string | null) => ["unread", orgId] as const,
  coaches: (orgId: string | null) => ["coaches", orgId] as const,
  nutritionTemplates: (orgId: string | null, q: string) => ["nutrition-templates", orgId, q] as const,
  nutritionTemplate: (orgId: string | null, id: string) => ["nutrition-template", orgId, id] as const,
  nutritionPlan: (orgId: string | null, id: string) => ["nutrition-plan", orgId, id] as const,
  customExercises: (orgId: string | null) => ["custom-exercises", orgId] as const,
} as const;

/** Query keys that represent active workout, schedule, and plan states */
export const PLAN_QUERY_KEYS = [
  "today",
  "schedule",
  "training-plans",
  "workout-day",
  "plan-templates",
  "plan-template",
  "dashboard",
] as const;

export type PlanQueryKey = (typeof PLAN_QUERY_KEYS)[number];

/**
 * Coach activity surfaces (card #52): the desk summary, the roster and any open
 * dossier. Pull-to-refresh on the desk or a dossier invalidates all three so a
 * badge cannot survive on one screen after it changed on another. The dossier
 * key is a prefix, so every `qk.client(orgId, id)` entry is covered.
 */
export async function invalidateCoachActivity(
  client: QueryClient = queryClient,
  orgId: string | null = null,
) {
  if (!orgId) return;
  return Promise.all([
    client.invalidateQueries({ queryKey: qk.dashboard(orgId) }),
    client.invalidateQueries({ queryKey: qk.clients(orgId) }),
    client.invalidateQueries({ queryKey: ["client", orgId] }),
  ]);
}

/**
 * Invalidate and refetch all active workout and plan queries across the app.
 * Called when the app transitions to active foreground state or when plans are assigned/modified.
 */
export async function invalidatePlanQueries(client: QueryClient = queryClient) {
  return Promise.all(
    PLAN_QUERY_KEYS.map((key) =>
      client.invalidateQueries({
        queryKey: [key],
        refetchType: "active",
      })
    )
  );
}

/**
 * The trainee's session history (card #51 follow-up): a flushed outbox row is
 * a new server-side session, so an open history screen must refetch now
 * instead of showing the pre-flush list until its 30s staleTime expires.
 * `qk.sessions` is the key behind `useWorkoutSessions`; nothing else changes.
 */
export async function invalidateSessionHistory(
  orgId: string | null,
  client: QueryClient = queryClient,
) {
  if (!orgId) return;
  return client.invalidateQueries({
    queryKey: qk.sessions(orgId),
    refetchType: "active",
  });
}

/**
 * Sets up an AppState listener that automatically invalidates and refetches active plan queries
 * whenever the app state transitions from background/inactive to active.
 */
export function setupAppStatePlanRefresh(client: QueryClient = queryClient) {
  let previousState: string = AppState.currentState ?? "unknown";

  const subscription = AppState.addEventListener("change", (nextState: AppStateStatus) => {
    if (Platform.OS !== "web") {
      focusManager.setFocused(nextState === "active");
    }
    if (previousState !== "active" && nextState === "active") {
      void invalidatePlanQueries(client);
    }
    previousState = nextState;
  });

  return subscription;
}
