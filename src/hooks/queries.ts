/**
 * Data hooks.
 *
 * Each hook takes the active workspace id explicitly instead of reading the
 * store inside, so a screen can pass a coach's own org id (the admin roster
 * does) and the cache key stays honest.
 */
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";

import type {
  ClientDetail,
  ClientProfile,
  DashboardSummary,
  NotificationPage,
  PlanAdherence,
  PlanTemplate,
  TodayWorkout,
  TrainingPlan,
  WorkoutDayDetail,
  WorkoutSchedule,
  WorkoutSessionSummary,
  NutritionTemplate,
  NutritionTemplateDetail,
  NutritionPlan,
  ExerciseListItem,
} from "@bashgino/types";


import { PLAN_SCHEDULE_WINDOW_DAYS } from "@bashgino/domain";

import * as api from "@/services/api/endpoints";
import { qk } from "@/services/query";

/**
 * Optional polling for the coach desk (card #52). The backend transport is
 * pull-only, so freshness is a 45s interval while the desk is focused plus
 * pull-to-refresh — never a socket.
 *
 * `staleTime` is stated explicitly (the global default is the same 30s) so the
 * activity contract survives a future change to the global policy: a coach
 * surface remembers a response for 30 seconds, and pull-to-refresh invalidates
 * the three keys through `invalidateCoachActivity`.
 */
export interface CoachActivityQueryOptions {
  refetchInterval?: number | false;
}

export function useDashboardSummary(
  orgId: string | null,
  options: CoachActivityQueryOptions = {},
) {
  return useQuery<DashboardSummary>({
    queryKey: qk.dashboard(orgId),
    queryFn: () => api.getDashboardSummary(orgId as string),
    enabled: Boolean(orgId),
    staleTime: 30_000,
    refetchInterval: options.refetchInterval,
  });
}

export function useClients(orgId: string | null, options: CoachActivityQueryOptions = {}) {
  return useQuery<ClientProfile[]>({
    queryKey: qk.clients(orgId),
    queryFn: () => api.getClients(orgId as string),
    enabled: Boolean(orgId),
    staleTime: 30_000,
    refetchInterval: options.refetchInterval,
  });
}

export function useClientDetail(orgId: string | null, clientId: string | undefined) {
  return useQuery<ClientDetail>({
    queryKey: qk.client(orgId, clientId ?? ""),
    queryFn: () => api.getClientDetail(orgId as string, clientId as string),
    enabled: Boolean(orgId && clientId),
    // The dossier header's badge comes from the same server-derived activity
    // facts as the roster; a 30s memory keeps the two consistent.
    staleTime: 30_000,
  });
}

export function usePlanTemplates(orgId: string | null) {
  return useQuery<PlanTemplate[]>({
    queryKey: qk.planTemplates(orgId),
    queryFn: () => api.getPlanTemplates(orgId as string),
    enabled: Boolean(orgId),
  });
}

export function usePlanTemplate(orgId: string | null, templateId: string | undefined) {
  return useQuery<PlanTemplate>({
    queryKey: qk.planTemplate(orgId, templateId ?? ""),
    queryFn: () => api.getPlanTemplateDetail(orgId as string, templateId as string),
    enabled: Boolean(orgId && templateId),
  });
}

export function useTrainingPlans(orgId: string | null) {
  return useQuery<TrainingPlan[]>({
    queryKey: qk.trainingPlans(orgId),
    queryFn: () => api.getTrainingPlans(orgId as string),
    enabled: Boolean(orgId),
  });
}

export function useTodayWorkout(orgId: string | null, date: string) {
  return useQuery<TodayWorkout>({
    queryKey: qk.today(orgId, date),
    queryFn: () => api.getTodayWorkout(orgId as string, date),
    enabled: Boolean(orgId),
  });
}

export function useWorkoutSchedule(orgId: string | null) {
  return useQuery<WorkoutSchedule>({
    queryKey: qk.schedule(orgId),
    // Same window as the offline pack (card #46): a session the pack stores
    // must also be reachable from the hub's list.
    queryFn: () => api.getWorkoutSchedule(orgId as string, { days: PLAN_SCHEDULE_WINDOW_DAYS }),
    enabled: Boolean(orgId),
  });
}

/** Trailing-30-day schedule adherence for the active plan (history page). */
export function usePlanAdherence(orgId: string | null) {
  return useQuery<PlanAdherence>({
    queryKey: qk.adherence(orgId),
    queryFn: () => api.getPlanAdherence(orgId as string, { days: 30 }),
    enabled: Boolean(orgId),
  });
}

export function useWorkoutDay(orgId: string | null, dayId: string | undefined, date?: string) {
  return useQuery<WorkoutDayDetail>({
    queryKey: qk.workoutDay(orgId, dayId ?? "", date),
    queryFn: () => api.getWorkoutDay(orgId as string, dayId as string, date),
    enabled: Boolean(orgId && dayId),
  });
}

export function useWorkoutSessions(orgId: string | null, limit = 30) {
  return useQuery<WorkoutSessionSummary[]>({
    queryKey: qk.sessions(orgId),
    queryFn: () => api.getWorkoutSessions(orgId as string, { limit }),
    enabled: Boolean(orgId),
  });
}

/**
 * The inbox, page by page. `next` is an absolute URL on the wire; the app only
 * needs its presence, because page N+1 is simply the next ordinal. The first
 * page is 20 rows (the server default), which is plenty for a phone screen and
 * keeps the initial gym-basement request small.
 */
export function useNotificationsFeed(orgId: string | null, pageSize = 20) {
  return useInfiniteQuery<NotificationPage>({
    queryKey: qk.notifications(orgId),
    queryFn: ({ pageParam }) =>
      api.getNotifications(orgId, { page: pageParam as number, pageSize }),
    initialPageParam: 1,
    getNextPageParam: (lastPage, allPages) => (lastPage.next ? allPages.length + 1 : undefined),
    enabled: Boolean(orgId),
  });
}

export function useUnreadCount(orgId: string | null) {
  return useQuery<{ unread_count: number }>({
    queryKey: qk.unread(orgId),
    queryFn: () => api.getUnreadCount(orgId),
    enabled: Boolean(orgId),
    staleTime: 60_000,
  });
}

export function useOrgCoaches(orgId: string | null) {
  return useQuery({
    queryKey: qk.coaches(orgId),
    queryFn: () => api.getOrgCoaches(orgId),
    enabled: Boolean(orgId),
  });
}

// ── Nutrition ───────────────────────────────────────────────────────────────

export function useNutritionTemplates(orgId: string | null, query = "") {
  return useQuery<NutritionTemplate[]>({
    queryKey: qk.nutritionTemplates(orgId, query),
    queryFn: () => api.getNutritionTemplates(orgId as string, query || undefined),
    enabled: Boolean(orgId),
  });
}

export function useNutritionTemplate(orgId: string | null, templateId: string | undefined) {
  return useQuery<NutritionTemplateDetail>({
    queryKey: qk.nutritionTemplate(orgId, templateId ?? ""),
    queryFn: () => api.getNutritionTemplateDetail(orgId as string, templateId as string),
    enabled: Boolean(orgId && templateId),
  });
}

export function useNutritionPlan(orgId: string | null, planId: string | undefined) {
  return useQuery<NutritionPlan>({
    queryKey: qk.nutritionPlan(orgId, planId ?? ""),
    queryFn: () => api.getNutritionPlanDetail(orgId as string, planId as string),
    enabled: Boolean(orgId && planId),
  });
}

export function useCustomExercises(orgId: string | null) {
  return useQuery<ExerciseListItem[]>({
    queryKey: qk.customExercises(orgId),
    queryFn: () => api.getCustomExercises(orgId),
    enabled: Boolean(orgId),
  });
}
