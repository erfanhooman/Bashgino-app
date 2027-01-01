/**
 * Typed endpoint functions — one place that knows the URLs.
 *
 * Call sites (screens, hooks) never build a path. If the API grows a trailing
 * slash or renames a segment, exactly one line changes here.
 */
import type {
  AppNotification,
  BillingDuration,
  BillingInfo,
  BillingPlan,
  BodyMeasurement,
  ClientDetail,
  ClientProfile,
  CompleteWorkoutPayload,
  DashboardSummary,
  Equipment,
  ExerciseDetail,
  ExerciseListItem,
  ExpoPushToken,
  ExpoPushTokenPayload,
  Invitation,
  LoginResponse,
  Membership,
  Muscle,
  MuscleGroup,
  NotificationPage,
  NotificationPreferences,
  NutritionLog,
  NutritionPlan,
  NutritionTemplate,
  NutritionTemplateDetail,
  OrgCoach,
  Organization,
  PersonalRecord,
  PlanAdherence,
  PlanTemplate,
  ProgressPhoto,
  SupportTicketDetail,
  TrainingPlanDay,
  SupportTicketSummary,
  TodayWorkout,
  TrainingPlan,
  TrialEligibility,
  UpdateWorkoutSessionPayload,
  User,
  WorkoutDayDetail,
  WorkoutDaySession,
  WorkoutDraftPayload,
  WorkoutSchedule,
  WorkoutSessionSummary,
} from "@bashgino/types";

import { apiRequest, saveTokens } from "./client";

const V1 = "/api/v1";

// ── Session ─────────────────────────────────────────────────────────────────

/**
 * Signs in with phone + password.
 *
 * The app always asks for `remember: true`: on a phone the session is the device
 * session, and a token that dies when the OS reclaims the process would force a
 * password every launch. `X-Auth-Transport: bearer` is what makes the server
 * return tokens at all.
 */
export async function login(username: string, password: string): Promise<LoginResponse> {
  const body = await apiRequest<LoginResponse>(`${V1}/auth/login/`, {
    method: "POST",
    anonymous: true,
    body: { username, password, remember: true },
  });
  if (body.access_token) {
    await saveTokens(body.access_token, body.refresh_token ?? null);
  }
  return body;
}

export async function logout(): Promise<void> {
  try {
    await apiRequest(`${V1}/auth/logout/`, { method: "POST" });
  } finally {
    await saveTokens(null, null);
  }
}

export function getMe(): Promise<User> {
  return apiRequest<User>(`${V1}/users/me/`);
}

export function updateMe(payload: Record<string, unknown>): Promise<User> {
  return apiRequest<User>(`${V1}/users/me/`, { method: "PATCH", body: payload });
}

export function getProfile(): Promise<Record<string, unknown>> {
  return apiRequest(`${V1}/users/me/profile/`);
}

export function updateProfile(payload: Record<string, unknown>): Promise<Record<string, unknown>> {
  return apiRequest(`${V1}/users/me/profile/`, { method: "PATCH", body: payload });
}

export function requestPasswordReset(phoneNumber: string): Promise<{ detail?: string }> {
  return apiRequest(`${V1}/auth/password/reset/request/`, {
    method: "POST",
    anonymous: true,
    body: { phone_number: phoneNumber },
  });
}

export function confirmPasswordReset(payload: {
  phone_number: string;
  code: string;
  new_password: string;
  new_password_confirm?: string;
}): Promise<{ detail?: string }> {
  return apiRequest(`${V1}/auth/password/reset/confirm/`, {
    method: "POST",
    anonymous: true,
    body: payload,
  });
}

export function changePassword(payload: {
  current_password: string;
  new_password: string;
  new_password_confirm?: string;
}): Promise<LoginResponse> {
  return apiRequest(`${V1}/auth/password/change/`, { method: "POST", body: payload });
}

export function sendOtp(phoneNumber: string, purpose: "REGISTRATION" | "PHONE_CHANGE" = "REGISTRATION") {
  return apiRequest<{ detail?: string; dev_code?: string; verification_id?: string }>(
    `${V1}/auth/otp/send/`,
    { method: "POST", anonymous: true, body: { phone_number: phoneNumber, purpose } },
  );
}

export function verifyRegistration(phoneNumber: string, code: string) {
  return apiRequest<{ verification_id: string; existing_user?: boolean }>(
    `${V1}/auth/registration/verify/`,
    { method: "POST", anonymous: true, body: { phone_number: phoneNumber, code } },
  );
}

// ── Workspaces ──────────────────────────────────────────────────────────────

/** Memberships, possibly with the organization expanded. */
export function getMyOrganizations(): Promise<(Membership & { organization: Organization })[]> {
  return apiRequest(`${V1}/organizations/my-organizations/`);
}

export function getOrganization(orgId: string): Promise<Organization> {
  return apiRequest<Organization>(`${V1}/organizations/${orgId}/`);
}

export function updateOrganization(orgId: string, payload: Record<string, unknown>): Promise<Organization> {
  return apiRequest<Organization>(`${V1}/organizations/${orgId}/`, { method: "PATCH", body: payload });
}

export function getOrgCoaches(orgId?: string | null): Promise<OrgCoach[]> {
  // This endpoint wraps its list in `{"coaches": […]}` rather than returning a
  // bare array or DRF's `{count, results}`, so accept all three shapes here.
  return apiRequest<OrgCoach[] | { coaches?: OrgCoach[]; results?: OrgCoach[] }>(
    `${V1}/organizations/coaches/`,
    { orgId },
  ).then((payload) => {
    if (Array.isArray(payload)) return payload;
    return payload.coaches ?? payload.results ?? [];
  });
}

// ── Coach desk ──────────────────────────────────────────────────────────────

export function getDashboardSummary(orgId: string): Promise<DashboardSummary> {
  return apiRequest<DashboardSummary>(`${V1}/dashboard-summary/`, { orgId });
}

export function getClients(orgId: string): Promise<ClientProfile[]> {
  return apiRequest<ClientProfile[]>(`${V1}/clients/`, { orgId });
}

export function getClientDetail(orgId: string, clientId: string): Promise<ClientDetail> {
  return apiRequest<ClientDetail>(`${V1}/clients/${clientId}/`, { orgId });
}

export function updateClient(orgId: string, clientId: string, payload: Record<string, unknown>) {
  return apiRequest<ClientProfile>(`${V1}/clients/${clientId}/`, { method: "PATCH", orgId, body: payload });
}

export function assignCoach(orgId: string, clientId: string, coachMembershipId: string, isPrimary = true) {
  return apiRequest(`${V1}/clients/${clientId}/assign/`, {
    method: "POST",
    orgId,
    body: { coach_membership_id: coachMembershipId, is_primary: isPrimary },
  });
}

export function reassignCoach(orgId: string, clientId: string, coachMembershipId: string) {
  return apiRequest(`${V1}/clients/${clientId}/reassign/`, {
    method: "POST",
    orgId,
    body: { new_coach_membership_id: coachMembershipId },
  });
}

export function archiveClient(orgId: string, clientId: string) {
  return apiRequest(`${V1}/clients/${clientId}/archive/`, { method: "POST", orgId });
}

export function getInvitations(
  orgId: string,
  filter?: string | { status?: string; role?: string }
): Promise<Invitation[]> {
  if (typeof filter === "string") {
    const query = filter ? `?status=${encodeURIComponent(filter)}` : "";
    return apiRequest<Invitation[]>(`${V1}/invitations/${query}`, { orgId });
  }
  const query = new URLSearchParams();
  if (filter?.status) query.set("status", filter.status);
  if (filter?.role) query.set("role", filter.role);
  const qs = query.toString() ? `?${query.toString()}` : "";
  return apiRequest<Invitation[]>(`${V1}/organizations/invitations/${qs}`, { orgId });
}

export function inviteUser(orgId: string, payload: { phone_number: string; role: string; assigned_coach_id?: string }) {
  return apiRequest<Invitation>(`${V1}/invitations/`, { method: "POST", orgId, body: payload });
}

export function resendInvitation(orgId: string, token: string) {
  return apiRequest<{ sms_sent?: boolean }>(`${V1}/invitations/${token}/resend/`, { method: "POST", orgId });
}

/** Cancel a pending invitation (PENDING → REVOKED; the link stops working). */
export function revokeInvitation(orgId: string, token: string) {
  return apiRequest(`${V1}/invitations/${token}/revoke/`, {
    method: "POST",
    orgId,
    body: {},
  });
}

/** Suspend or restore one coach/trainee membership in this space. */
export function suspendOrganizationMember(orgId: string, membershipId: string, suspended: boolean) {
  return apiRequest(`${V1}/organizations/members/${membershipId}/suspend/`, {
    method: "POST",
    orgId,
    body: { suspended },
  });
}

/** Remove a coach/trainee from the space (soft delete; rejoining restores). */
export function removeOrganizationMember(orgId: string, membershipId: string) {
  return apiRequest(`${V1}/organizations/members/${membershipId}/remove/`, {
    method: "POST",
    orgId,
    body: {},
  });
}

// ── Exercise catalogue ──────────────────────────────────────────────────────

export function getExercises(params: {
  q?: string;
  page?: number;
  pageSize?: number;
  /** Leaf muscle (canonical name or Persian label). Mutually exclusive with `parentMuscleGroup`. */
  muscle?: string;
  /**
   * Parent muscle group key from `getMuscleGroups()` (card #53). The backend
   * expands it to every muscle in the group's regions, primary or secondary.
   * Mutually exclusive with `muscle`: one request carries one muscle scope.
   */
  parentMuscleGroup?: string;
  equipment?: string;
  category?: string;
  ids?: string[];
} = {}): Promise<ExerciseListItem[] | { count: number; next: string | null; results: ExerciseListItem[] }> {
  // The server ANDs both filters when they are sent together, which turns a
  // mixed parent+leaf state into a silently-empty library. The picker keeps the
  // two scopes exclusive; this guard makes any future caller obey the contract.
  if (params.muscle && params.parentMuscleGroup) {
    throw new Error("getExercises: pass either muscle or parentMuscleGroup, never both");
  }
  const query = new URLSearchParams();
  if (params.q) query.set("q", params.q);
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("page_size", String(params.pageSize));
  if (params.muscle) query.set("muscle", params.muscle);
  if (params.parentMuscleGroup) query.set("parent_muscle_group", params.parentMuscleGroup);
  if (params.equipment) query.set("equipment", params.equipment);
  if (params.category) query.set("category", params.category);
  if (params.ids?.length) query.set("ids", params.ids.join(","));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiRequest(`${V1}/exercises/${suffix}`);
}

export function getExerciseDetail(exerciseId: string): Promise<ExerciseDetail> {
  return apiRequest<ExerciseDetail>(`${V1}/exercises/${exerciseId}/`);
}

export function getMuscles(): Promise<Muscle[]> {
  return apiRequest<Muscle[]>(`${V1}/muscles/`);
}

/**
 * Parent muscle groups for the picker (card #53). `AllowAny`: the app asks
 * anonymously on purpose so an expired access token cannot 401 a public
 * reference list and blank the chips.
 */
export function getMuscleGroups(): Promise<MuscleGroup[]> {
  return apiRequest<MuscleGroup[]>(`${V1}/muscles/groups/`, { anonymous: true });
}

export function getEquipmentList(): Promise<Equipment[]> {
  return apiRequest<Equipment[]>(`${V1}/equipment/`);
}

// ── Training plans ──────────────────────────────────────────────────────────

export function getTrainingPlans(orgId: string, clientId?: string): Promise<TrainingPlan[]> {
  const query = clientId ? `?client=${encodeURIComponent(clientId)}` : "";
  return apiRequest<TrainingPlan[]>(`${V1}/training-plans/${query}`, { orgId });
}

export function getTrainingPlanDetail(orgId: string, planId: string): Promise<TrainingPlan> {
  return apiRequest<TrainingPlan>(`${V1}/training-plans/${planId}/`, { orgId });
}

export function updateTrainingPlan(orgId: string, planId: string, payload: unknown): Promise<TrainingPlan> {
  return apiRequest<TrainingPlan>(`${V1}/training-plans/${planId}/`, {
    method: "PATCH",
    orgId,
    body: payload,
  });
}

export function getPlanTemplates(orgId: string, q?: string): Promise<PlanTemplate[]> {
  const query = q ? `?q=${encodeURIComponent(q)}` : "";
  return apiRequest<PlanTemplate[]>(`${V1}/plan-templates/${query}`, { orgId });
}

export function getPlanTemplateDetail(orgId: string, templateId: string): Promise<PlanTemplate> {
  return apiRequest<PlanTemplate>(`${V1}/plan-templates/${templateId}/`, { orgId });
}

export function createPlanTemplate(orgId: string, payload: unknown): Promise<PlanTemplate> {
  return apiRequest<PlanTemplate>(`${V1}/plan-templates/`, { method: "POST", orgId, body: payload });
}

export function updatePlanTemplate(orgId: string, templateId: string, payload: unknown): Promise<PlanTemplate> {
  return apiRequest<PlanTemplate>(`${V1}/plan-templates/${templateId}/`, {
    method: "PATCH",
    orgId,
    body: payload,
  });
}

export function deletePlanTemplate(orgId: string, templateId: string): Promise<void> {
  return apiRequest(`${V1}/plan-templates/${templateId}/`, { method: "DELETE", orgId });
}

export function setPlanTemplateAssignments(
  orgId: string,
  templateId: string,
  payload: { client_profile_ids: string[]; sync_content?: boolean; confirm_supersede?: boolean },
) {
  return apiRequest(`${V1}/plan-templates/${templateId}/assignments/`, {
    method: "PUT",
    orgId,
    body: payload,
  });
}

// ── Trainee workout ─────────────────────────────────────────────────────────

export function getTodayWorkout(orgId: string, date?: string): Promise<TodayWorkout> {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  return apiRequest<TodayWorkout>(`${V1}/training-plans/today/${query}`, { orgId });
}

export function getWorkoutSchedule(orgId: string, params: { from?: string; days?: number } = {}): Promise<WorkoutSchedule> {
  const query = new URLSearchParams();
  if (params.from) query.set("from", params.from);
  if (params.days) query.set("days", String(params.days));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiRequest<WorkoutSchedule>(`${V1}/training-plans/schedule/${suffix}`, { orgId });
}

export interface PlanRevisionRecord {
  id: string;
  revision_number: number;
  created_at?: string;
  created_by_name?: string;
  snapshot?: {
    name?: string;
    goal?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    days?: TrainingPlanDay[];
  };
}

/** History of a plan copy: the live state + every stored snapshot. */
export function getTrainingPlanRevisions(
  orgId: string,
  planId: string,
): Promise<{ current: { revision_number: number; status: string }; revisions: PlanRevisionRecord[] }> {
  return apiRequest(`${V1}/training-plans/${planId}/revisions/`, { orgId });
}

/** Bring an old snapshot back as the plan content (and optionally activate it). */
export function restoreTrainingPlanRevision(
  orgId: string,
  planId: string,
  revisionNumber: number,
  payload: { activate?: boolean; confirm_supersede?: boolean } = {},
): Promise<TrainingPlan> {
  return apiRequest(`${V1}/training-plans/${planId}/revisions/${revisionNumber}/restore/`, {
    method: "POST",
    orgId,
    body: payload,
  });
}

/** Trailing-window schedule adherence for the active plan (dated plans only). */
export function getPlanAdherence(
  orgId: string,
  params: { days?: number; clientId?: string } = {},
): Promise<PlanAdherence> {
  const query = new URLSearchParams();
  if (params.days) query.set("days", String(params.days));
  if (params.clientId) query.set("client_id", params.clientId);
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiRequest<PlanAdherence>(`${V1}/training-plans/adherence/${suffix}`, { orgId });
}

export function getWorkoutDay(orgId: string, dayId: string, date?: string): Promise<WorkoutDayDetail> {
  const query = date ? `?date=${encodeURIComponent(date)}` : "";
  return apiRequest<WorkoutDayDetail>(`${V1}/training-plans/days/${dayId}/${query}`, { orgId });
}

/**
 * Some list endpoints answer `{count, results}` (the session history does, the
 * roster does not). Normalising here means no screen has to know which.
 */
function unwrapList<T>(payload: T[] | { results?: T[] } | null): T[] {
  if (Array.isArray(payload)) return payload;
  if (payload && Array.isArray(payload.results)) return payload.results;
  return [];
}

/**
 * `GET /api/v1/workout-sessions/` — a trainee's own history, or a coach's view
 * of one assigned trainee.
 *
 * The coach scope is `?client_id=<profile>`, not `?client=`: the backend's
 * `_client_for_request` reads `client_id`, checks the coach assignment and
 * returns 403 otherwise. A `?client=` query is silently ignored, which used to
 * render an empty dossier timeline for every coach.
 */
export function getWorkoutSessions(
  orgId: string,
  params: { limit?: number; clientId?: string } = {},
): Promise<WorkoutSessionSummary[]> {
  const query = new URLSearchParams();
  if (params.limit) query.set("limit", String(params.limit));
  if (params.clientId) query.set("client_id", params.clientId);
  const suffix = query.toString() ? `?${query.toString()}` : "";
  return apiRequest<WorkoutSessionSummary[] | { results: WorkoutSessionSummary[] }>(
    `${V1}/workout-sessions/${suffix}`,
    { orgId },
  ).then(unwrapList);
}

export function completeWorkout(orgId: string, payload: CompleteWorkoutPayload): Promise<WorkoutSessionSummary> {
  return apiRequest<WorkoutSessionSummary>(`${V1}/workout-sessions/complete/`, {
    method: "POST",
    orgId,
    body: payload,
  });
}

/**
 * Auto-save the live draft of a workout in progress (card #161). Upsert keyed
 * by `client_session_uuid`; the draft never counts as history until
 * `completeWorkout` promotes the same attempt id.
 */
export function saveWorkoutDraft(
  orgId: string,
  payload: WorkoutDraftPayload,
): Promise<{ session: WorkoutDaySession }> {
  return apiRequest<{ session: WorkoutDaySession }>(`${V1}/workout-sessions/draft/`, {
    method: "PUT",
    orgId,
    body: payload,
  });
}

/** Discard an in-progress draft (zero-set exit → status back to pending). */
export function discardWorkoutDraft(orgId: string, clientSessionUuid: string): Promise<void> {
  return apiRequest<void>(
    `${V1}/workout-sessions/draft/?client_session_uuid=${encodeURIComponent(clientSessionUuid)}`,
    { method: "DELETE", orgId },
  );
}

/**
 * Correct a logged session's manual duration (card #51) — the only field the
 * API lets a trainee or their coach edit after the fact. `null` clears it and
 * the length derives from the timestamps again. Answers the updated summary
 * row, so the history cache can be patched without a refetch.
 *
 * A re-POST of `complete/` with the same `client_session_uuid` deliberately
 * does NOT edit anything: the first write wins, and this endpoint is the one
 * correction path.
 */
export function updateWorkoutSession(
  orgId: string,
  sessionId: string,
  payload: UpdateWorkoutSessionPayload,
): Promise<WorkoutSessionSummary> {
  return apiRequest<WorkoutSessionSummary>(`${V1}/workout-sessions/${sessionId}/`, {
    method: "PATCH",
    orgId,
    body: payload,
  });
}

export function getPersonalRecords(orgId: string, clientId?: string): Promise<PersonalRecord[]> {
  const query = clientId ? `?client=${encodeURIComponent(clientId)}` : "";
  return apiRequest<PersonalRecord[]>(`${V1}/personal-records/${query}`, { orgId });
}

// ── Nutrition ───────────────────────────────────────────────────────────────

export function getNutritionTemplates(orgId: string, q?: string): Promise<NutritionTemplate[]> {
  const query = q ? `?q=${encodeURIComponent(q)}` : "";
  return apiRequest<NutritionTemplate[]>(`${V1}/nutrition-templates/${query}`, { orgId });
}

export function getNutritionTemplateDetail(
  orgId: string,
  templateId: string,
): Promise<NutritionTemplateDetail> {
  return apiRequest<NutritionTemplateDetail>(`${V1}/nutrition-templates/${templateId}/`, { orgId });
}

export function getNutritionPlans(orgId: string, clientId?: string): Promise<NutritionPlan[]> {
  const query = clientId ? `?client=${encodeURIComponent(clientId)}` : "";
  return apiRequest<NutritionPlan[]>(`${V1}/nutrition-plans/${query}`, { orgId });
}

export function submitNutritionLog(
  orgId: string,
  payload: { log_date: string; meals_followed: string[]; notes?: string },
): Promise<NutritionLog> {
  return apiRequest<NutritionLog>(`${V1}/nutrition-logs/submit/`, { method: "POST", orgId, body: payload });
}

export function getNutritionLogs(orgId: string, clientId?: string): Promise<NutritionLog[]> {
  const query = clientId ? `?client=${encodeURIComponent(clientId)}` : "";
  return apiRequest<NutritionLog[]>(`${V1}/nutrition-logs/${query}`, { orgId });
}

// ── Progress ────────────────────────────────────────────────────────────────

export function getMeasurements(orgId: string, clientId?: string): Promise<BodyMeasurement[]> {
  const query = clientId ? `?client=${encodeURIComponent(clientId)}` : "";
  return apiRequest<BodyMeasurement[]>(`${V1}/measurements/${query}`, { orgId });
}

export function recordMeasurement(orgId: string, payload: Record<string, unknown>): Promise<BodyMeasurement> {
  return apiRequest<BodyMeasurement>(`${V1}/measurements/`, { method: "POST", orgId, body: payload });
}

export function getProgressPhotos(orgId: string, clientId?: string): Promise<ProgressPhoto[]> {
  const query = clientId ? `?client=${encodeURIComponent(clientId)}` : "";
  return apiRequest<ProgressPhoto[]>(`${V1}/progress-photos/${query}`, { orgId });
}

// ── Notifications ───────────────────────────────────────────────────────────

/**
 * `GET /notifications/` — newest first, always paginated.
 *
 * The API answers `{count, next, previous, page_size, results}`. An older
 * deployment (or a proxy that unwraps the envelope) may still answer a bare
 * array; normalising here keeps the inbox screen from rendering `undefined`
 * rows during a rollout.
 */
export async function getNotifications(
  orgId?: string | null,
  params: { page?: number; pageSize?: number } = {},
): Promise<NotificationPage> {
  const query = new URLSearchParams();
  if (params.page) query.set("page", String(params.page));
  if (params.pageSize) query.set("page_size", String(params.pageSize));
  const suffix = query.toString() ? `?${query.toString()}` : "";
  const payload = await apiRequest<NotificationPage | AppNotification[]>(
    `${V1}/notifications/${suffix}`,
    { orgId },
  );
  if (Array.isArray(payload)) {
    return { count: payload.length, next: null, previous: null, results: payload };
  }
  return {
    count: payload?.count ?? payload?.results?.length ?? 0,
    next: payload?.next ?? null,
    previous: payload?.previous ?? null,
    page_size: payload?.page_size,
    results: payload?.results ?? [],
  };
}

export function getUnreadCount(orgId?: string | null): Promise<{ unread_count: number }> {
  return apiRequest<{ unread_count: number }>(`${V1}/notifications/unread-count/`, { orgId });
}

export function markNotificationRead(orgId: string | null, id: string) {
  return apiRequest(`${V1}/notifications/${id}/read/`, { method: "PATCH", orgId });
}

export function markAllNotificationsRead(orgId: string | null) {
  return apiRequest(`${V1}/notifications/mark-all-read/`, { method: "POST", orgId });
}

/**
 * Register this device's Expo token. `token` is the upsert key: re-registering
 * from the same phone (or after switching accounts) moves the row instead of
 * leaving a second one that would push to the wrong person.
 */
export function registerExpoPushToken(payload: ExpoPushTokenPayload): Promise<ExpoPushToken> {
  return apiRequest<ExpoPushToken>(`${V1}/notifications/push-token/`, {
    method: "POST",
    body: payload,
  });
}

/** Remove this device's token on sign-out. Body `{token}` is the contract. */
export function unregisterExpoPushToken(token: string): Promise<{ message?: string; deleted?: number }> {
  return apiRequest(`${V1}/notifications/push-token/`, {
    method: "DELETE",
    body: { token },
  });
}

export function getNotificationPreferences(orgId?: string | null): Promise<NotificationPreferences> {
  return apiRequest<NotificationPreferences>(`${V1}/notifications/preferences/`, { orgId });
}

export function updateNotificationPreferences(orgId: string | null, payload: NotificationPreferences) {
  return apiRequest(`${V1}/notifications/preferences/`, { method: "PATCH", orgId, body: payload });
}

// ── Training authoring ──────────────────────────────────────────────────────
//
// The authoring endpoints take the plan as one document (`days[]` → `exercises[]`,
// each with its own prescription), which is also the shape `packages/domain`
// validates. Screens build the draft, the domain layer checks it, this layer
// ships it.

export function createTrainingPlan(orgId: string, payload: unknown): Promise<TrainingPlan> {
  return apiRequest<TrainingPlan>(`${V1}/training-plans/`, { method: "POST", orgId, body: payload });
}

export function deleteTrainingPlan(orgId: string, planId: string) {
  return apiRequest(`${V1}/training-plans/${planId}/`, { method: "DELETE", orgId });
}

export function instantiateTemplate(
  orgId: string,
  templateId: string,
  clientProfileId: string,
  name?: string,
  confirmSupersede?: boolean,
): Promise<TrainingPlan> {
  return apiRequest<TrainingPlan>(`${V1}/plan-templates/${templateId}/instantiate/`, {
    method: "POST",
    orgId,
    body: {
      client_profile: clientProfileId,
      ...(name ? { name } : {}),
      ...(confirmSupersede ? { confirm_supersede: true } : {}),
    },
  });
}

// ── Nutrition authoring ─────────────────────────────────────────────────────

export function createNutritionTemplate(orgId: string, payload: unknown): Promise<NutritionTemplate> {
  return apiRequest<NutritionTemplate>(`${V1}/nutrition-templates/`, {
    method: "POST",
    orgId,
    body: payload,
  });
}

export function updateNutritionTemplate(
  orgId: string,
  templateId: string,
  payload: unknown,
): Promise<NutritionTemplate> {
  return apiRequest<NutritionTemplate>(`${V1}/nutrition-templates/${templateId}/`, {
    method: "PATCH",
    orgId,
    body: payload,
  });
}

export function deleteNutritionTemplate(orgId: string, templateId: string) {
  return apiRequest(`${V1}/nutrition-templates/${templateId}/`, { method: "DELETE", orgId });
}

export function setNutritionTemplateAssignments(orgId: string, templateId: string, body: unknown) {
  return apiRequest(`${V1}/nutrition-templates/${templateId}/assignments/`, {
    method: "PUT",
    orgId,
    body,
  });
}

export function getNutritionPlanDetail(orgId: string, planId: string): Promise<NutritionPlan> {
  return apiRequest<NutritionPlan>(`${V1}/nutrition-plans/${planId}/`, { orgId });
}

export function createNutritionPlan(orgId: string, payload: unknown): Promise<NutritionPlan> {
  return apiRequest<NutritionPlan>(`${V1}/nutrition-plans/`, { method: "POST", orgId, body: payload });
}

export function updateNutritionPlan(
  orgId: string,
  planId: string,
  payload: unknown,
): Promise<NutritionPlan> {
  return apiRequest<NutritionPlan>(`${V1}/nutrition-plans/${planId}/`, {
    method: "PATCH",
    orgId,
    body: payload,
  });
}

// ── Custom exercises ────────────────────────────────────────────────────────

export function getCustomExercises(orgId?: string | null): Promise<ExerciseListItem[]> {
  return apiRequest<{ results?: ExerciseListItem[] } | ExerciseListItem[]>(
    `${V1}/custom-exercises/`,
    { orgId },
  ).then((payload) => (Array.isArray(payload) ? payload : payload.results ?? []));
}

export function createCustomExercise(
  orgId: string,
  payload: { name: string; category?: string; instructions?: string },
): Promise<ExerciseListItem> {
  return apiRequest<ExerciseListItem>(`${V1}/custom-exercises/`, {
    method: "POST",
    orgId,
    body: payload,
  });
}

// ── Onboarding / invitations ────────────────────────────────────────────────
//
// These run before a session exists, so they opt out of the Authorization header
// (`anonymous`) and must not carry a tenant id.

export async function register(payload: {
  full_name: string;
  phone_number?: string;
  email?: string;
  password: string;
  password_confirm?: string;
  account_type?: "ORGANIZATION" | "COACH";
  organization_name?: string;
  otp_code?: string;
  verification_id?: string;
  /** The API refuses an account without consent; keep it required here too. */
  terms_accepted: true;
  terms_version?: string;
}): Promise<LoginResponse> {
  const body = await apiRequest<LoginResponse>(`${V1}/auth/register/`, {
    method: "POST",
    anonymous: true,
    body: {
      ...payload,
      password_confirm: payload.password_confirm ?? payload.password,
    },
  });
  if (body.access_token) {
    await saveTokens(body.access_token, body.refresh_token ?? null);
  }
  return body;
}

export function getSpaceDetailsSchema(language: "fa" | "en" = "fa") {
  return apiRequest<unknown>(`${V1}/organizations/space-details-schema/?lang=${language}`);
}

export function createSpace(payload: {
  name: string;
  organization_type?: "GYM" | "SOLO_STUDIO";
  details?: Record<string, unknown>;
  contact_email?: string;
  contact_phone?: string;
  verification_id?: string;
}): Promise<Organization> {
  return apiRequest<Organization>(`${V1}/organizations/`, {
    method: "POST",
    body: {
      name: payload.name,
      organization_type: payload.organization_type ?? "GYM",
      details: payload.details ?? {},
      contact_email: payload.contact_email,
      contact_phone: payload.contact_phone,
      ...(payload.verification_id ? { verification_id: payload.verification_id } : {}),
    },
  });
}

export function getInvitation(token: string): Promise<Invitation> {
  return apiRequest<Invitation>(`${V1}/invitations/${token}/`, { anonymous: true });
}

export function sendInviteOtp(token: string) {
  return apiRequest<{ sent?: boolean }>(`${V1}/invitations/${token}/otp/send/`, {
    method: "POST",
    anonymous: true,
    body: {},
  });
}

export function verifyInviteOtp(token: string, code: string) {
  return apiRequest<{ verification_id: string }>(`${V1}/invitations/${token}/otp/verify/`, {
    method: "POST",
    anonymous: true,
    body: { code },
  });
}

export async function claimInvitation(
  token: string,
  payload: {
    verification_id: string;
    full_name: string;
    password: string;
    password_confirm?: string;
    birth_date?: string | null;
    terms_accepted?: boolean;
    terms_version?: string;
  },
): Promise<LoginResponse> {
  const body = await apiRequest<LoginResponse>(`${V1}/invitations/${token}/claim/`, {
    method: "POST",
    anonymous: true,
    body: {
      ...payload,
      password_confirm: payload.password_confirm ?? payload.password,
      birth_date: payload.birth_date ?? null,
      terms_accepted: payload.terms_accepted ?? true,
    },
  });
  if (body.access_token) {
    await saveTokens(body.access_token, body.refresh_token ?? null);
  }
  return body;
}

export async function acceptInvitation(token: string): Promise<LoginResponse> {
  const body = await apiRequest<LoginResponse>(`${V1}/invitations/${token}/claim/`, {
    method: "POST",
    body: {},
  });
  if (body.access_token) {
    await saveTokens(body.access_token, body.refresh_token ?? null);
  }
  return body;
}

export function getTerms() {
  return apiRequest<{
    version: string;
    effective_date: string;
    content: string;
    sections?: { title: string; body: string }[];
  }>(`${V1}/auth/terms/`, { anonymous: true });
}

// ── Support ─────────────────────────────────────────────────────────────────

export function getSupportTickets(): Promise<SupportTicketSummary[]> {
  return apiRequest<SupportTicketSummary[]>(`${V1}/support/tickets/`);
}

export function createSupportTicket(payload: {
  subject: string;
  message: string;
  priority?: string;
}): Promise<SupportTicketDetail> {
  return apiRequest<SupportTicketDetail>(`${V1}/support/tickets/`, {
    method: "POST",
    body: payload,
  });
}

export function getSupportTicket(id: string): Promise<SupportTicketDetail> {
  return apiRequest<SupportTicketDetail>(`${V1}/support/tickets/${id}/`);
}

export function replySupportTicket(id: string, message: string): Promise<SupportTicketDetail> {
  return apiRequest<SupportTicketDetail>(`${V1}/support/tickets/${id}/messages/`, {
    method: "POST",
    body: { message },
  });
}

export function closeSupportTicket(id: string): Promise<SupportTicketDetail> {
  return apiRequest<SupportTicketDetail>(`${V1}/support/tickets/${id}/close/`, {
    method: "POST",
  });
}

// ── Uploads ─────────────────────────────────────────────────────────────────

export function getUploadIntent(orgId: string, payload: { kind: string; content_type?: string }) {
  return apiRequest<{ upload_url: string; photo_id?: string; fields?: Record<string, string> }>(
    `${V1}/progress-photos/upload-intent/`,
    { method: "POST", orgId, body: payload },
  );
}

export function confirmPhotoUpload(orgId: string, photoId: string, payload: unknown = {}) {
  return apiRequest(`${V1}/progress-photos/${photoId}/confirm/`, {
    method: "POST",
    orgId,
    body: payload,
  });
}

export function submitPhotoFeedback(orgId: string, photoId: string, payload: unknown) {
  return apiRequest(`${V1}/progress-photos/${photoId}/`, {
    method: "PATCH",
    orgId,
    body: payload,
  });
}

/**
 * Upload a local image as the current user's avatar.
 *
 * React Native has no `File`/`Blob` for a picked asset, so the multipart body is
 * assembled from `{uri, name, type}` — `apiRequest` passes FormData through
 * untouched so the runtime can set the boundary.
 */
// ── App release policy ──────────────────────────────────────────────────────

/**
 * Anonymous release policy + store links (`GET /api/v1/app/config/`).
 *
 * The only endpoint the update gate may call before the build is trusted: the
 * server exempts it from the 426 gate, so a blocked app can always learn how to
 * update itself.
 */
export function getAppConfig(platform = "android"): Promise<unknown> {
  return apiRequest(`${V1}/app/config/?platform=${encodeURIComponent(platform)}`, { anonymous: true });
}

export function uploadAvatar(uri: string, mimeType = "image/jpeg") {
  const extension = mimeType.split("/")[1] ?? "jpg";
  const form = new FormData();
  form.append("file", {
    uri,
    name: `avatar.${extension}`,
    type: mimeType,
  } as unknown as Blob);
  return apiRequest<{ avatar_url?: string }>(`${V1}/users/me/avatar/`, {
    method: "POST",
    body: form,
  });
}

// ── Billing & Subscriptions ─────────────────────────────────────────────────

export function getBillingPlans() {
  return apiRequest<{
    plans: BillingPlan[];
    durations?: BillingDuration[];
    currency?: string;
    /** False while the gateway has no credentials: paid checkout is off. */
    payments_enabled?: boolean;
    /** One trial per verified phone, across all workspaces (cards #72/#50). */
    trial_available?: boolean;
    trial_eligibility?: TrialEligibility;
  }>(`${V1}/billing/plans/`);
}

/**
 * Persian copy for a trial blocked for this phone. The server remains the
 * authority (`trial_available` / `trial_eligibility.reason`); this only
 * translates its verdict so the UI never shows the raw code or a wrong
 * message. Unknown reasons fall back to a neutral unavailable line.
 */
export function trialBlockedMessage(reason: string | null | undefined): string {
  switch (reason) {
    case "TRIAL_ALREADY_USED":
      return "دوره آزمایشی برای این شماره موبایل قبلاً استفاده شده است؛ پلن‌های اشتراکی همیشه قابل خرید هستند.";
    case "TRIAL_PHONE_UNVERIFIED":
      return "برای فعال‌سازی دوره آزمایشی، ابتدا شماره موبایل خود را تأیید کنید.";
    case "AUTHENTICATION_REQUIRED":
      return "برای مشاهده وضعیت دوره آزمایشی وارد حساب کاربری شوید.";
    default:
      return "دوره آزمایشی در حال حاضر در دسترس نیست؛ لطفاً یکی از پلن‌های اشتراکی را انتخاب کنید.";
  }
}

export function getSubscription(orgId?: string | null): Promise<BillingInfo> {
  return apiRequest<BillingInfo>(`${V1}/billing/subscription/`, { orgId });
}

/** Claim the verified phone's one-time free period (never touches the gateway). */
export function activateTrial(): Promise<{ subscription: BillingInfo }> {
  return apiRequest(`${V1}/billing/trial/activate/`, {
    method: "POST",
    body: {},
  });
}

export function checkoutPlan(
  planSlug: string,
  durationMonths = 1,
): Promise<{
  order: unknown;
  payment: { payment_url?: string; gateway_url?: string; redirect_url?: string };
}> {
  return apiRequest(`${V1}/billing/checkout/`, {
    method: "POST",
    body: { plan_slug: planSlug, duration_months: durationMonths },
  });
}
