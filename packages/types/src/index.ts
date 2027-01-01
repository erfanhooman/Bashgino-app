/**
 * API contracts.
 *
 * These mirror the DRF serializers exactly — field names, nullability and the
 * snake_case keys the API actually sends. They were derived by introspecting the
 * running backend (`Serializer().fields`), not from the OpenAPI document, which
 * carries no component schemas for this project.
 *
 * When a serializer changes, change the matching interface here: the Android
 * client is written against these types, so a stale shape is a compile error at
 * the call site instead of a blank row on a screen.
 */

// ── Identity and tenancy ────────────────────────────────────────────────────

export type MembershipRole = "ORG_ADMIN" | "COACH" | "CLIENT";
export type OrganizationType = "GYM" | "SOLO_STUDIO";
export type OnboardingStatus = "INVITED" | "ONBOARDING_PENDING" | "ACTIVE" | "ARCHIVED";

export interface UserProfile {
  id?: string;
  birth_date?: string | null;
  gender?: string | null;
  height_cm?: number | null;
  weight_kg?: number | null;
  bio?: string | null;
  avatar_url?: string | null;
  [key: string]: unknown;
}

export interface User {
  id: string;
  full_name: string;
  email: string | null;
  phone_number: string | null;
  is_active: boolean;
  is_platform_admin: boolean;
  onboarding_status: OnboardingStatus;
  onboarding_step: number;
  phone_verified: boolean;
  role: MembershipRole | null;
  account_type: string | null;
  last_login_at: string | null;
  created_at: string;
  profile: UserProfile | null;
  bio?: string | null;
  avatar_url?: string | null;
}

export interface Organization {
  id: string;
  name: string;
  slug: string;
  organization_type: OrganizationType;
  logo_url: string | null;
  contact_email: string | null;
  contact_phone: string | null;
  activities: string[] | null;
  city: string | null;
  address: string | null;
  coach_count: number | null;
  branch_count: number | null;
  website: string | null;
  social_handles: string[] | null;
  description: string | null;
  details: Record<string, unknown> | null;
  is_active: boolean;
  created_at: string;
}

export interface Membership {
  id: string;
  user: User | string;
  organization: Organization | string;
  role: MembershipRole;
  is_active: boolean;
  joined_at: string;
}

/** The workspace block every successful auth response carries. */
export interface ActiveOrganization {
  id: string;
  name: string;
  slug: string;
  role: MembershipRole;
}

export interface LoginResponse {
  expires_in: number;
  session_id: string;
  remembered: boolean;
  access_token?: string;
  refresh_token?: string;
  token_type?: string;
  active_organization: ActiveOrganization | null;
  user: User;
}

// ── Organization staff ──────────────────────────────────────────────────────

export interface OrgCoach {
  membership_id: string;
  user_id: string;
  full_name: string;
  email: string | null;
  phone_number: string | null;
  role: MembershipRole;
  is_active: boolean;
  joined_at: string;
  client_count: number;
  active_plans: number;
  is_suspended?: boolean;
  suspended_at?: string | null;
}

// ── Roster ──────────────────────────────────────────────────────────────────

export type ClientStatus = "INVITED" | "ONBOARDING_PENDING" | "ACTIVE" | "ARCHIVED";

/**
 * Coach activity feed (card #52), derived on read by the backend.
 *
 * `in_progress` is defined but unwritable in this release — no endpoint opens
 * an `IN_PROGRESS` session, so live payloads only carry `idle` or
 * `completed_today`. The third value stays in the vocabulary so a historical
 * row or a future start writer cannot force a string at the call site.
 */
export type WorkoutActivityStatus = "idle" | "in_progress" | "completed_today";

export interface PrimaryCoach {
  full_name: string;
  coach_membership_id: string;
  coach_id: string;
  email?: string | null;
}

/**
 * The roster row. There is deliberately no `membership` key: the trainee is
 * `user` and the responsible coach is `primary_coach`. Reading
 * `client.membership.user` silently renders an unnamed row for everyone.
 */
export interface ClientProfile {
  id: string;
  organization: string;
  status: ClientStatus;
  notes: string | null;
  user: User | null;
  primary_coach: PrimaryCoach | null;
  /** Derived per request; never stored on the profile. */
  workout_status: WorkoutActivityStatus;
  /**
   * Newest COMPLETED session's stamp (`completed_at`, falling back to
   * `started_at` for imported rows without one); null when never completed.
   */
  last_workout_completed_at: string | null;
  /** Card #168 — current ACTIVE plan, used by the assignment warning. */
  active_plan?: { id: string; name: string } | null;
  /** Membership row backing this profile (target of suspend / remove actions). */
  membership_id?: string;
  is_suspended?: boolean;
  age?: number | null;
  height_cm?: number | null;
  weight_kg?: number | null;
  injury_history?: string | null;
  goal?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ClientDetail extends ClientProfile {
  training_plans?: TrainingPlan[];
  nutrition_plans?: NutritionPlan[];
  measurements?: BodyMeasurement[];
  personal_records?: PersonalRecord[];
}

// ── Dashboard ───────────────────────────────────────────────────────────────

/**
 * One row of the coach activity feed (`GET /dashboard-summary/`, card #52).
 * `plan_day_name` / `plan_name` are null for ad-hoc sessions, so the screen
 * falls back to a generic "جلسه تمرینی" label; `completed_at` is null only for
 * imported rows that predate the completion stamp.
 */
export interface RecentCompletion {
  session_id: string;
  client_profile: string;
  client_name: string;
  plan_day_name: string | null;
  plan_name: string | null;
  completed_at: string | null;
  /** Trainee-typed minutes, or null when only the wall-clock delta exists. */
  duration_minutes: number | null;
  /** Every logged set row, skipped prescriptions included. */
  set_count: number;
}

export interface DashboardSummary {
  week: { from: string; to: string };
  workouts_logged: number;
  active_plans: number;
  active_clients: number;
  total_clients: number;
  pending_clients: number;
  /** Newest 10 COMPLETED sessions across the caller's roster, desc. */
  recent_completions: RecentCompletion[];
}

// ── Exercise catalogue ──────────────────────────────────────────────────────

export interface Muscle {
  id: string;
  canonical_name: string;
  localized_name_fa?: string | null;
  body_part?: string | null;
  heatmap_id?: string | null;
  view?: string | null;
}

export interface Equipment {
  id: string;
  canonical_name: string;
  localized_name_fa?: string | null;
}

/**
 * `GET /api/v1/muscles/groups/` — the picker's parent muscle groups (card #53).
 *
 * `key` is the value the exercises endpoint accepts as `parent_muscle_group`
 * (its Persian/English labels resolve too, but the key is the stable token).
 * The endpoint is AllowAny and returns the fixed taxonomy order, including
 * groups whose `exercise_count` is 0 (`full_body`) — callers must render them
 * rather than treat zero as "missing".
 */
export interface MuscleGroup {
  key: string;
  label_fa: string;
  label_en: string;
  muscle_count: number;
  exercise_count: number;
}

/**
 * Media row of an exercise detail.
 *
 * The API returns the raw object-store key plus an optional resolved URL; it
 * does not return a single `url` field. Prefer `public_url`, fall back to
 * `s3_key`, and let the client resolve loopback hosts (`resolveMediaUrl`).
 */
export interface ExerciseMedia {
  id: string;
  media_type?: string | null;
  s3_key?: string | null;
  public_url?: string | null;
  order_index?: number | null;
}

/** Localisation row; the wire keys are `language_code` / `localized_name`. */
export interface ExerciseTranslation {
  id?: string;
  language_code: string;
  localized_name: string;
  description?: string | null;
  instructions?: string | null;
  coach_tips?: string | null;
}

export interface ExerciseListItem {
  id: string;
  canonical_name: string;
  localized_name: string | null;
  thumbnail_url: string | null;
  image_urls?: string[];
  category: string | null;
  movement_pattern: string | null;
  exercise_type: string | null;
  difficulty: string | null;
  primary_muscles: Muscle[];
  equipment: Equipment[];
  is_deprecated: boolean;
}

/**
 * `GET /api/v1/exercises/{id}/` — the catalogue detail contract.
 *
 * Deliberately not an extension of `ExerciseListItem`: the detail endpoint has
 * no `localized_name` / `thumbnail_url` / `image_urls`, and custom exercises
 * (same URL, org-scoped) answer with `name` + `instructions` and no muscle
 * collections. Callers therefore treat the muscle arrays as optional and pick
 * the display name from the translations (see `normalizeExerciseDetail`).
 */
export interface ExerciseDetail {
  id: string;
  canonical_name?: string | null;
  /** Org custom exercises only; global exercises use `canonical_name`. */
  name?: string | null;
  category?: string | null;
  movement_pattern?: string | null;
  exercise_type?: string | null;
  difficulty?: string | null;
  body_part?: string | null;
  description?: string | null;
  /** Custom exercises only; global instructions live in the translation rows. */
  instructions?: string | null;
  met?: string | number | null;
  tags?: string[];
  goals?: string[];
  is_unilateral?: boolean;
  is_bodyweight?: boolean;
  is_deprecated?: boolean;
  primary_muscles?: Muscle[];
  secondary_muscles?: Muscle[];
  equipment?: Equipment[];
  translations?: ExerciseTranslation[];
  media?: ExerciseMedia[];
}

// ── Training plans ──────────────────────────────────────────────────────────

export type PlanStatus = "DRAFT" | "ACTIVE" | "ARCHIVED" | "SUPERSEDED";
export type ScheduleMode = "WEEKLY" | "FLEXIBLE";

export interface TrainingPlanExercise {
  id: string;
  exercise: string;
  exercise_name: string;
  /** Persian exercise name (fa translation); null → fall back to `exercise_name`. */
  exercise_name_fa?: string | null;
  alternative_exercise: string | null;
  order_index: number;
  target_sets: number;
  target_reps: string;
  /** Explicit per-set pyramid targets; null/absent = uniform `target_reps`. */
  target_reps_list?: number[] | null;
  /** Server-resolved one-target-per-set list; the runner seeds every set from it. */
  target_reps_per_set?: number[] | null;
  /** Opaque superset link shared by back-to-back rows; null/absent = solo. */
  superset_group?: string | null;
  target_duration_list?: number[] | null;
  target_duration_per_set?: number[] | null;
  target_duration_seconds: number | null;
  target_weight_kg: number | null;
  previous_actual_weight_kg?: number | null;
  target_rpe: number | null;
  rest_interval_seconds: number;
  tempo: string | null;
  coach_instructions: string | null;
}

export interface TrainingPlanDay {
  id: string;
  day_number: number;
  name: string;
  description: string | null;
  order_index: number;
  weekday: number | null;
  exercises: TrainingPlanExercise[];
}

export interface PlanSummaryDay {
  id: string;
  day_number: number;
  name: string;
  weekday: number | null;
  exercise_count: number;
  set_count?: number;
  estimated_duration_minutes?: number;
}

export interface PlanSummary {
  next_date?: string | null;
  next_day?: PlanSummaryDay | null;
  id: string;
  name: string;
  goal: string;
  schedule_mode: ScheduleMode;
  start_date: string | null;
  end_date: string | null;
  revision_number?: number;
  days?: PlanSummaryDay[];
}

export interface TrainingPlan {
  id: string;
  organization: string;
  client_profile: string;
  client_name: string;
  creator_membership: string | null;
  creator_name: string | null;
  name: string;
  description: string | null;
  goal: string;
  start_date: string | null;
  end_date: string | null;
  schedule_mode: ScheduleMode;
  status: PlanStatus;
  revision_number: number;
  days: TrainingPlanDay[];
  source_template: string | null;
  created_at: string;
  updated_at: string;
}

// ── Schedule / today ────────────────────────────────────────────────────────

export type TodayReason =
  | "SCHEDULED"
  | "REST_DAY"
  | "BEFORE_START"
  | "NO_PLAN"
  | "NO_DAYS";

export interface TodayWorkout {
  date: string;
  weekday: number;
  schedule_mode: ScheduleMode | null;
  reason: TodayReason;
  plan: PlanSummary | null;
  day: TrainingPlanDay | null;
  next_date: string | null;
  next_day: PlanSummaryDay | null;
}

export interface ScheduleOccurrence {
  /** `null` on a dateless FLEXIBLE day — never assume a date. */
  date: string | null;
  weekday: number | null;
  is_today: boolean;
  /** FLEXIBLE only: the day the coach's timing (or order) suggests. */
  suggested?: boolean;
  /** IN_PROGRESS = a live draft exists for this occurrence (card #161). */
  status: "SCHEDULED" | "IN_PROGRESS" | "COMPLETED";
  day: {
    id: string;
    name: string;
    day_number: number;
    weekday: number | null;
    exercise_count: number;
    set_count: number;
    estimated_duration_minutes?: number;
  };
}

/** A live unfinished workout of the active plan (card #163) — hub «در جریان». */
export interface InProgressWorkout {
  client_session_uuid: string | null;
  /** Local date of the draft's started_at — feeds the day overview `?date=`. */
  date: string;
  weekday: number | null;
  started_at: string;
  updated_at: string | null;
  completed_sets: number;
  day: ScheduleOccurrence["day"];
}

export interface WorkoutSchedule {
  from: string | null;
  to: string | null;
  plan: PlanSummary | null;
  occurrences: ScheduleOccurrence[];
  /** Live drafts of the active plan across dates (card #163). */
  in_progress?: InProgressWorkout[];
}

/** `GET /training-plans/adherence/` — trailing-window schedule adherence. */
export interface PlanAdherence {
  from: string;
  to: string;
  plan: { id: string; name: string; schedule_mode: ScheduleMode } | null;
  /** Weekly plans only; a free program has no calendar. */
  available: boolean;
  scheduled: number;
  completed: number;
  percent: number | null;
}

/**
 * The compact session payload `GET /training-plans/days/<id>/` returns: a
 * COMPLETED history row, or the live IN_PROGRESS draft to resume (card #161).
 */
export interface WorkoutDaySession {
  id: string;
  client_session_uuid?: string | null;
  status: WorkoutSessionStatus;
  started_at: string | null;
  completed_at: string | null;
  updated_at?: string | null;
  duration_minutes: number | null;
  client_notes: string | null;
  set_count: number;
  completed_set_count: number;
  /** The day endpoint includes the attempt's set rows; pack copies may omit them. */
  sets?: WorkoutLogSet[];
}

/** `GET /training-plans/days/<id>/` — the overview before starting a session. */
export interface WorkoutDayDetail {
  date?: string;
  weekday?: number;
  plan: PlanSummary;
  day: TrainingPlanDay;
  session: WorkoutDaySession | null;
  [key: string]: unknown;
}

// ── Sessions ────────────────────────────────────────────────────────────────

export type WorkoutSessionStatus = "IN_PROGRESS" | "COMPLETED" | "ABANDONED";

export interface WorkoutSessionSummary {
  id: string;
  client_profile: string;
  plan_day_id: string | null;
  plan_day_name: string | null;
  plan_name: string | null;
  started_at: string;
  completed_at: string | null;
  status: WorkoutSessionStatus;
  client_notes: string | null;
  set_count: number;
  completed_set_count: number;
  exercise_count: number;
  /**
   * Hand-logged length (card #51): what the trainee typed on the finish card
   * or corrected from history. Null = never typed, the server derives the
   * length from `started_at`/`completed_at` and `duration_seconds` carries it.
   */
  duration_minutes: number | null;
  duration_seconds: number | null;
  total_volume_kg: number | null;
  /** The performed set rows (card #164) — what was actually lifted/repped. */
  sets?: WorkoutLogSet[];
}

export interface WorkoutLogSet {
  id?: string;
  exercise: string;
  exercise_name?: string;
  /** Stored name snapshot — names the set even after the plan changes (#164). */
  exercise_name_snapshot?: string | null;
  set_number: number;
  actual_reps: number | null;
  actual_weight_kg: number | null;
  actual_rpe: number | null;
  actual_duration_seconds: number | null;
  is_completed: boolean;
}

/** What the client posts to `workout-sessions/complete/`. */
export interface CompleteWorkoutPayload {
  client_session_uuid: string;
  plan_day_id?: string | null;
  started_at: string;
  completed_at?: string;
  /**
   * Manual duration in whole minutes, 1..1440 (card #51). Omitted or null
   * means "derive from the timestamps"; 0 is a 400 on the server — never send
   * it. A re-POST with the same UUID keeps the first value, so a correction is
   * a PATCH (see `UpdateWorkoutSessionPayload`).
   */
  duration_minutes?: number | null;
  client_notes?: string;
  sets: Array<{
    exercise_id: string;
    set_number: number;
    actual_reps?: number | null;
    actual_weight_kg?: number | null;
    actual_rpe?: number | null;
    actual_duration_seconds?: number | null;
    is_completed?: boolean;
  }>;
}

/** Body of `PUT /workout-sessions/draft/` (card #161). */
export interface WorkoutDraftPayload {
  client_session_uuid: string;
  plan_day_id?: string | null;
  started_at: string;
  duration_minutes?: number | null;
  client_notes?: string;
  sets: Array<{
    exercise_id: string;
    set_number: number;
    actual_reps?: number | null;
    actual_weight_kg?: number | null;
    actual_duration_seconds?: number | null;
    is_completed: boolean;
  }>;
}

/**
 * Body of `PATCH /workout-sessions/<uuid>/` (card #51). Only the manual
 * duration is writable; `null` clears it so the length derives from the
 * timestamps again.
 */
export interface UpdateWorkoutSessionPayload {
  duration_minutes: number | null;
}

// ── Plan templates ──────────────────────────────────────────────────────────

export interface PlanTemplateDay {
  key?: string;
  name: string;
  week_day?: number | null;
  exercises: Array<{
    exercise_id: string;
    name?: string;
    sets: number;
    reps: string;
    duration_seconds?: number | null;
    weight_kg?: number | null;
    rpe?: number | null;
    rest_seconds: number;
    tempo?: string;
    instructions?: string;
  }>;
}

export interface PlanTemplate {
  id: string;
  organization: string;
  name: string;
  description: string | null;
  goal: string;
  schedule_mode: ScheduleMode;
  day_count: number;
  exercise_count: number;
  assigned_count: number;
  is_ready: boolean;
  can_manage: boolean;
  days?: unknown[];
  assignments?: Array<{
    plan_id?: string;
    client_profile: string;
    client_name?: string;
    is_active?: boolean;
    start_date?: string | null;
    end_date?: string | null;
  }>;
  created_at: string;
  updated_at: string;
}

// ── Nutrition ───────────────────────────────────────────────────────────────
//
// Shapes below mirror `apps/nutrition/serializers.py` exactly. An earlier draft
// guessed at `title`/`foods`/`amount`; the API says `name`/`food_items`/
// `quantity`, and a wrong guess renders a plan with empty meal names.

export interface MealFoodItem {
  id?: string;
  food_name: string;
  quantity: string;
  calories: number | null;
  protein_g: number | null;
  carbs_g: number | null;
  fat_g: number | null;
  source?: string;
  alternatives?: string;
  order_index?: number;
}

export interface NutritionMeal {
  id?: string;
  name: string;
  time_indicator: string;
  order_index?: number;
  target_calories: number | null;
  coach_notes: string;
  is_mandatory: boolean;
  food_items: MealFoodItem[];
}

export interface NutritionAssignment {
  plan_id: string;
  client_profile: string;
  client_name: string;
  is_active: boolean;
  start_date: string | null;
  end_date: string | null;
}

export interface NutritionTemplate {
  id: string;
  organization?: string;
  creator_membership?: string | null;
  creator_name?: string;
  name: string;
  description: string | null;
  daily_calories_target: number | null;
  protein_grams_target: number | string | null;
  carbs_grams_target: number | string | null;
  fat_grams_target: number | string | null;
  is_public_to_org: boolean;
  meal_count: number;
  food_count: number;
  assigned_count: number;
  is_ready: boolean;
  can_manage: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface NutritionTemplateDetail extends NutritionTemplate {
  meals: NutritionMeal[];
  assignments: NutritionAssignment[];
}

export interface NutritionPlan {
  id: string;
  organization?: string;
  client_profile: string;
  client_name?: string;
  creator_name?: string;
  source_template?: string | null;
  name: string;
  description: string | null;
  daily_calories_target: number | null;
  protein_grams_target: number | string | null;
  carbs_grams_target: number | string | null;
  fat_grams_target: number | string | null;
  start_date: string;
  end_date: string | null;
  is_active: boolean;
  meals: NutritionMeal[];
  created_at?: string;
  updated_at?: string;
}

export interface NutritionLog {
  id: string;
  client_profile: string;
  log_date: string;
  meals_followed: string[];
  notes: string | null;
  created_at: string;
}

// ── Invitations ─────────────────────────────────────────────────────────────

export type InvitationStatus = "PENDING" | "ACCEPTED" | "EXPIRED" | "CANCELLED";

export interface Invitation {
  token: string;
  organization: string;
  organization_name: string;
  recipient_phone: string;
  recipient_phone_masked?: string;
  role: MembershipRole;
  status: InvitationStatus;
  created_at: string;
  expires_at: string | null;
  claim_url?: string;
  sms_sent?: boolean;
}

export interface PublicInvitation {
  organization_name: string;
  organization_type: OrganizationType;
  role: MembershipRole;
  inviter_name: string | null;
  recipient_phone_masked: string;
  recipient_matches_session: boolean | null;
  status: InvitationStatus;
  expires_at: string | null;
}

// ── Progress ────────────────────────────────────────────────────────────────

export interface BodyMeasurement {
  id: string;
  client_profile: string;
  measured_at: string;
  weight_kg: number | null;
  body_fat_percent: number | null;
  muscle_mass_kg: number | null;
  chest_cm: number | null;
  waist_cm: number | null;
  hip_cm: number | null;
  arm_cm: number | null;
  thigh_cm: number | null;
  notes: string | null;
  created_at: string;
}

export interface ProgressPhoto {
  id: string;
  client_profile: string;
  pose: string;
  taken_at: string;
  notes: string | null;
  photo_url: string | null;
  status: "PENDING" | "CONFIRMED" | string;
  coach_feedback: string | null;
  created_at: string;
}

export interface PersonalRecord {
  id: string;
  client_profile: string;
  exercise: string;
  exercise_name: string;
  record_type: string;
  value: number;
  achieved_at: string;
}

// ── Notifications ───────────────────────────────────────────────────────────
//
// `notification_type` is a small closed vocabulary on the server (billing,
// training, support, auth). Codes outside the union still render — the inbox
// falls back to the bell icon — but a known code must never be a string in the
// client, or the SUBSCRIPTION_STATUS row loses its billing affordance.

export type NotificationType =
  | "NEW_PLAN"
  | "PLAN_UPDATE"
  | "COACH_FEEDBACK"
  | "WORKOUT_COMPLETED"
  | "SUBSCRIPTION_STATUS"
  | "SECURITY"
  | "SUPPORT_REPLY"
  | "SUPPORT_CUSTOMER_REPLY"
  | "SUPPORT_TICKET_NEW"
  | "SYSTEM";

export interface AppNotification {
  id: string;
  organization: string | null;
  title: string;
  message: string;
  notification_type: NotificationType;
  /** Web-shaped target (`/fa/workout/today`); the app maps it to an expo route. */
  target_route: string | null;
  is_read: boolean;
  created_at: string;
}

/**
 * DRF pagination envelope (`StandardResultsSetPagination`).
 *
 * The inbox is always paginated — `next`/`previous` are absolute URLs and
 * `page_size` is echoed by this backend. `results` is the only field a screen
 * reads; the URLs are presence flags, never navigated by the client.
 */
export interface PaginatedResponse<T> {
  count: number;
  next: string | null;
  previous: string | null;
  page_size?: number;
  results: T[];
}

export type NotificationPage = PaginatedResponse<AppNotification>;

/** One device's Expo handle (`POST /notifications/push-token/`). */
export type ExpoPushPlatform = "ios" | "android";

export interface ExpoPushTokenPayload {
  /** The upsert key; the server moves an existing row to the current user. */
  token: string;
  platform?: ExpoPushPlatform | "";
  device_name?: string;
}

export interface ExpoPushToken {
  id: string;
  token: string;
  platform: ExpoPushPlatform | "";
  device_name: string;
  created_at: string;
  updated_at: string;
}

/** `data` on an Expo push message, produced by `notifications.push.build_payload`. */
export interface PushNotificationData {
  /** The same web-shaped target the inbox row carries. */
  url?: string;
  type?: string;
  notification_id?: string;
}

export interface NotificationPreferences {
  in_app_enabled: boolean;
  plan_update_alerts: boolean;
  feedback_alerts: boolean;
}

// ── Errors ──────────────────────────────────────────────────────────────────

export interface BilingualMessage {
  en?: string;
  fa?: string;
}

export type FieldErrors = Record<string, BilingualMessage | string | string[]>;

export interface ApiErrorBody {
  code?: string;
  message?: string;
  message_en?: string;
  message_fa?: string;
  messages?: BilingualMessage;
  field_errors?: FieldErrors;
  [key: string]: unknown;
}

// ── Support ─────────────────────────────────────────────────────────────────

export type SupportTicketStatus = "OPEN" | "IN_PROGRESS" | "WAITING_ON_USER" | "RESOLVED" | "CLOSED";

export interface SupportTicketMessage {
  id: string;
  sender_type: "USER" | "SUPPORT" | "SYSTEM";
  sender_name: string;
  body: string;
  created_at: string;
}

export interface SupportTicketSummary {
  id: string;
  ticket_number: string;
  subject: string;
  status: SupportTicketStatus;
  priority: "LOW" | "NORMAL" | "HIGH" | "URGENT";
  last_message: string;
  last_message_at: string | null;
  created_at: string;
  assigned_to: string | null;
}

export interface SupportTicketDetail extends SupportTicketSummary {
  messages: SupportTicketMessage[];
  closed_at: string | null;
}

// ── Billing & Subscriptions ─────────────────────────────────────────────────

export interface BillingPlan {
  slug: string;
  name_fa: string;
  name_en: string;
  description_fa: string;
  description_en: string;
  monthly_price: number;
  currency: string;
  maximum_users: number | null;
  is_unlimited: boolean;
  is_trial: boolean;
  features?: string[];
}

export interface BillingDuration {
  months: number;
  discount_percent: number;
  label_fa: string;
}

export interface BillingInfo {
  state?: string;
  status: string | null;
  is_active: boolean;
  is_trial: boolean;
  plan: BillingPlan | null;
  starts_at: string | null;
  ends_at: string | null;
  days_remaining: number;
  seats_used?: number;
  seats_limit?: number;
  /** Server-authoritative one-trial-per-verified-phone rule (cards #72/#50). */
  trial_available?: boolean;
  trial_eligibility?: TrialEligibility;
  trial_reason?: string;
}

/** The one-trial-per-verified-phone verdict every client reads, never computes. */
export interface TrialEligibility {
  eligible: boolean;
  reason: string;
}
