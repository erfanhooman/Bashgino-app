/**
 * HTTP transport for the Android client.
 *
 * The web app authenticates with HttpOnly cookies + a CSRF double-submit; a
 * native app cannot read those cookies, so this client uses the backend's
 * documented second transport instead: `X-Auth-Transport: bearer` makes the
 * server return `access_token` / `refresh_token` in the JSON body, and every
 * request carries `Authorization: Bearer …`. CSRF is skipped by the server for
 * header transport (`DualTransportAuthentication.authenticate`), which is why
 * no `X-CSRFToken` appears anywhere in this file.
 *
 * Tokens live in Expo SecureStore (Android Keystore-backed), never AsyncStorage
 * and never in the bundle.
 */
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";

import { appVersionHeaders } from "@/services/appUpdate/version";
import type { ApiErrorBody } from "@bashgino/types";

const FALLBACK_BASE = "http://10.0.2.2:8888";

/**
 * `10.0.2.2` is the Android emulator's alias for the host machine. A physical
 * device needs the host's LAN address instead, so the base URL is configurable
 * through `EXPO_PUBLIC_API_URL` (build profile / `.env`) with the app-config
 * value as the fallback — never hardcoded at a call site.
 */
export const API_BASE_URL: string = (
  process.env.EXPO_PUBLIC_API_URL ??
  (Constants.expoConfig?.extra as { apiUrl?: string } | undefined)?.apiUrl ??
  FALLBACK_BASE
)
  .replace(/\/+$/, "")
  .replace(/\/api\/v1$/, "");

const ACCESS_TOKEN_KEY = "bashgino.access_token";
const REFRESH_TOKEN_KEY = "bashgino.refresh_token";
const REQUEST_TIMEOUT_MS = 20_000;

export class ApiError extends Error {
  status: number;
  code?: string;
  fieldErrors?: ApiErrorBody["field_errors"];
  /** Seconds the server asked the client to wait (429 `Retry-After`). */
  retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    code?: string,
    fieldErrors?: ApiErrorBody["field_errors"],
    retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

interface TokenState {
  access: string | null;
  refresh: string | null;
  loaded: boolean;
}

const tokens: TokenState = { access: null, refresh: null, loaded: false };

let refreshInFlight: Promise<boolean> | null = null;

/** Called whenever the session dies, so the store can drop the user. */
type SessionExpiredHandler = () => void;
let onSessionExpired: SessionExpiredHandler | null = null;

export function setSessionExpiredHandler(handler: SessionExpiredHandler | null): void {
  onSessionExpired = handler;
}

/**
 * Called on any `426 Upgrade Required` response (ADR-020). The app update store
 * turns it into the blocking update screen; the transport only reports it.
 */
type UpdateRequiredHandler = (body: unknown) => void;
let onUpdateRequired: UpdateRequiredHandler | null = null;

export function setUpdateRequiredHandler(handler: UpdateRequiredHandler | null): void {
  onUpdateRequired = handler;
}

export async function loadTokens(): Promise<TokenState> {
  if (tokens.loaded) return tokens;
  const [access, refresh] = await Promise.all([
    SecureStore.getItemAsync(ACCESS_TOKEN_KEY).catch(() => null),
    SecureStore.getItemAsync(REFRESH_TOKEN_KEY).catch(() => null),
  ]);
  tokens.access = access;
  tokens.refresh = refresh;
  tokens.loaded = true;
  return tokens;
}

export async function saveTokens(access: string | null, refresh: string | null): Promise<void> {
  tokens.access = access;
  tokens.refresh = refresh;
  tokens.loaded = true;
  await Promise.all([
    access ? SecureStore.setItemAsync(ACCESS_TOKEN_KEY, access) : SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY),
    refresh ? SecureStore.setItemAsync(REFRESH_TOKEN_KEY, refresh) : SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
  ]).catch(() => undefined);
}

export async function clearTokens(): Promise<void> {
  tokens.access = null;
  tokens.refresh = null;
  tokens.loaded = true;
  await Promise.all([
    SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY).catch(() => undefined),
    SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY).catch(() => undefined),
  ]);
}

export function hasRefreshToken(): boolean {
  return Boolean(tokens.refresh);
}

/** milliseconds until the access token expires, or null when it has no `exp`. */
export function accessTokenRemainingMs(): number | null {
  if (!tokens.access) return null;
  const payload = tokens.access.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(
      decodeURIComponent(
        atob(payload.replace(/-/g, "+").replace(/_/g, "/"))
          .split("")
          .map((char) => `%${`00${char.charCodeAt(0).toString(16)}`.slice(-2)}`)
          .join(""),
      ),
    ) as { exp?: number };
    if (!json.exp) return null;
    return json.exp * 1000 - Date.now();
  } catch {
    return null;
  }
}

/**
 * Exchanges the refresh token for a new pair.
 *
 * Single-flight: the roster, the dashboard and the notification badge all fire
 * on the same screen, and three concurrent refreshes would rotate the token
 * family three times — the server treats a replayed rotated token as theft and
 * revokes the session.
 */
export async function refreshSession(): Promise<boolean> {
  if (!tokens.refresh) return false;
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const response = await fetchWithTimeout(`${API_BASE_URL}/api/v1/auth/token/refresh/`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          "X-Auth-Transport": "bearer",
          // Refresh is still a native request: without the version headers an
          // outdated build could rotate its session and keep browsing.
          ...appVersionHeaders(),
        },
        body: JSON.stringify({ refresh: tokens.refresh }),
      });
      if (!response.ok) return false;
      const body = (await response.json()) as {
        access_token?: string;
        refresh_token?: string;
      };
      if (!body.access_token) return false;
      // The refresh endpoint rotates the pair; keeping the old refresh token
      // would make the next refresh look like a replay.
      await saveTokens(body.access_token, body.refresh_token ?? tokens.refresh);
      return true;
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function hasPersian(text: string): boolean {
  return /[\u0600-\u06FF]/.test(text);
}

/**
 * The API wraps every auth/billing failure as `{ error: { code, message_fa, … } }`.
 * Reading the envelope's top level instead of `error` silently discards the real
 * message, which is how "wrong password" used to surface as a session or network
 * error. Every reader below goes through this.
 */
function unwrapErrorBody(body: unknown): ApiErrorBody {
  const record = asRecord(body);
  if (!record) return {};
  return (asRecord(record.error) ?? record) as ApiErrorBody;
}

/** First usable string in a value that may be a string, list or {fa,en} pair. */
function firstText(value: unknown): string | null {
  if (typeof value === "string") return value.trim() || null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = firstText(item);
      if (text) return text;
    }
    return null;
  }
  const record = asRecord(value);
  if (record) {
    for (const key of ["fa", "en"]) {
      const text = record[key];
      if (typeof text === "string" && text.trim()) return text.trim();
    }
  }
  return null;
}

function fieldErrorMessage(value: unknown): string | null {
  const record = asRecord(value);
  if (!record) return null;
  for (const entry of Object.values(record)) {
    const text = firstText(entry);
    if (text) return text;
  }
  return null;
}

export const NETWORK_ERROR_MESSAGE = "ارتباط با سرور برقرار نشد. اتصال اینترنت خود را بررسی کنید.";
export const AUTH_INVALID_CREDENTIALS_MESSAGE =
  "اطلاعات ورود نادرست است. شماره موبایل و رمز عبور را بررسی کنید.";
export const RATE_LIMITED_MESSAGE = "تعداد تلاش‌های ناموفق زیاد است. لطفاً کمی بعد دوباره تلاش کنید.";
export const SERVICE_UNAVAILABLE_MESSAGE = "سرویس موقتاً در دسترس نیست. کمی بعد دوباره تلاش کنید.";
const UNKNOWN_ERROR_MESSAGE = "خطای ناشناخته رخ داده است. لطفاً مجدداً تلاش کنید.";

/** Persian copy for codes that can arrive without a `message_fa`. */
const ERROR_CODE_MESSAGES: Record<string, string> = {
  INVALID_CREDENTIALS: AUTH_INVALID_CREDENTIALS_MESSAGE,
  AUTHENTICATION_REQUIRED: "برای ادامه باید وارد حساب کاربری شوید.",
  // DRF's `NotAuthenticated.default_code` wins over the handler's mapping in
  // this backend, so an anonymous 401 actually arrives with this code.
  NOT_AUTHENTICATED: "برای ادامه باید وارد حساب کاربری شوید.",
  SESSION_EXPIRED: "نشست شما منقضی شده است. دوباره وارد شوید.",
  TOO_MANY_ATTEMPTS: RATE_LIMITED_MESSAGE,
  PERMISSION_DENIED: "اجازه انجام این کار را ندارید.",
  RESOURCE_NOT_FOUND: "موردی یافت نشد.",
  VALIDATION_ERROR: "مقادیر ارسال‌شده معتبر نیستند.",
  SERVICE_UNAVAILABLE: SERVICE_UNAVAILABLE_MESSAGE,
  PAYMENTS_DISABLED: "پرداخت آنلاین هنوز فعال نشده است. لطفاً بعداً دوباره تلاش کنید.",
  NETWORK_ERROR: NETWORK_ERROR_MESSAGE,
};

/** Common raw validator/API strings, mirroring the web's translator. */
const ENGLISH_MESSAGE_PATTERNS: [RegExp, string][] = [
  [
    /invalid credentials|no active account/i,
    "اطلاعات ورود نادرست است. شماره موبایل و رمز عبور را بررسی کنید.",
  ],
  [/already exists/i, "حساب کاربری با این مشخصات قبلاً ثبت‌نام کرده است."],
  [/this field is required|this field may not be blank/i, "تکمیل این فیلد الزامی است."],
  [/this field may not be null/i, "این فیلد نمی‌تواند خالی باشد."],
  [/too many requests|throttl/i, "تعداد درخواست‌ها بیش از حد مجاز است. لطفاً کمی صبر کنید."],
  [/session expired|token .*expired/i, "نشست شما منقضی شده است. دوباره وارد شوید."],
  [/permission denied|forbidden|not allowed/i, "اجازه انجام این کار را ندارید."],
  [/not found/i, "موردی یافت نشد."],
  [/enter a valid phone|phone number/i, "شماره موبایل معتبر نیست."],
  [/password/i, "رمز عبور معتبر نیست."],
];

/** Never leak English into the Persian UI; map known copy, else say unknown. */
function toPersianMessage(text: string | null): string | null {
  if (!text) return null;
  if (hasPersian(text)) return text;
  for (const [pattern, persian] of ENGLISH_MESSAGE_PATTERNS) {
    if (pattern.test(text)) return persian;
  }
  return null;
}

/** Exported for the error-contract tests; only `apiRequest` calls it in app code. */
export function messageFromBody(body: unknown, status: number): string {
  const record = unwrapErrorBody(body);
  const messages = asRecord(record.messages);

  const direct =
    toPersianMessage(typeof messages?.fa === "string" ? messages.fa : null) ??
    toPersianMessage(typeof record.message_fa === "string" ? record.message_fa : null) ??
    toPersianMessage(typeof record.message === "string" ? record.message : null) ??
    toPersianMessage(typeof record.detail === "string" ? record.detail : null);
  if (direct) return direct;

  const field = toPersianMessage(fieldErrorMessage(record.field_errors));
  if (field) return field;

  const code = typeof record.code === "string" ? record.code : "";
  if (code && ERROR_CODE_MESSAGES[code]) return ERROR_CODE_MESSAGES[code];

  if (status === 401) {
    // A bare 401 carries no code. Authenticated failures always name
    // `NOT_AUTHENTICATED` / `SESSION_EXPIRED` (handled above), so the remaining
    // producer is the anonymous login endpoint: rejected credentials.
    return AUTH_INVALID_CREDENTIALS_MESSAGE;
  }
  if (status === 403) return "اجازه انجام این کار را ندارید.";
  if (status === 404) return "موردی یافت نشد.";
  if (status === 429) return RATE_LIMITED_MESSAGE;
  if (status >= 500) return "خطای سرور. لطفاً بعداً دوباره تلاش کنید.";
  return UNKNOWN_ERROR_MESSAGE;
}

/**
 * `Retry-After` arrives either as delta-seconds or as an HTTP date, depending on
 * the proxy in front of the API. Both forms are valid; unparseable values are
 * treated as absent so the UI falls back to copy without a countdown.
 */
export function parseRetryAfterHeader(value: string | null | undefined): number | null {
  const raw = value?.trim();
  if (!raw) return null;
  if (/^\d+$/.test(raw)) return Number(raw);
  const timestamp = Date.parse(raw);
  if (Number.isNaN(timestamp)) return null;
  return Math.max(0, Math.ceil((timestamp - Date.now()) / 1000));
}

/** Some gateways put the wait in the JSON body instead of (or with) the header. */
function retryAfterFromBody(body: ApiErrorBody): number | null {
  const raw = body.retry_after;
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.max(0, Math.ceil(raw));
  if (typeof raw === "string") return parseRetryAfterHeader(raw);
  return null;
}

export interface RequestOptions {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  /** Tenant scope — the active workspace. Omitted on auth and personal endpoints. */
  orgId?: string | null;
  signal?: AbortSignal;
  /** Skip the Authorization header (login, OTP, invitation lookup). */
  anonymous?: boolean;
  /** Skip the 401 → refresh → retry pass (the refresh call itself). */
  noRetry?: boolean;
}

async function rawRequest(path: string, options: RequestOptions, authorization: string | null): Promise<Response> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    // The catalogue localises `localized_name` from this header; without it the
    // API falls back to Persian only when the header is absent, and RN sends
    // nothing by default.
    "Accept-Language": "fa",
    // Native transport. Without this every request is cookie-authenticated, and
    // `/auth/login/` returns no tokens at all (the server only puts them in the
    // body when the client asks for bearer) — the app then looks signed in until
    // it restarts and the in-memory cookie jar is gone.
    "X-Auth-Transport": "bearer",
    // Identifies the build so the server can retire an outdated one (426) and
    // count active versions. Absent headers look like the web PWA — never gated.
    ...appVersionHeaders(),
  };
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }
  if (authorization) headers.Authorization = `Bearer ${authorization}`;
  if (options.orgId) headers["X-Organization-Id"] = options.orgId;

  // FormData must go out untouched: React Native has to set the multipart
  // boundary itself, and stringifying a FormData produces `{}`.
  const body =
    options.body === undefined
      ? undefined
      : options.body instanceof FormData
        ? options.body
        : JSON.stringify(options.body);

  return fetchWithTimeout(`${API_BASE_URL}${path}`, {
    method: options.method ?? "GET",
    headers,
    body,
    signal: options.signal,
  });
}

export async function apiRequest<T>(path: string, options: RequestOptions = {}): Promise<T> {
  await loadTokens();

  // Proactive refresh: an access token with under a minute left will die mid
  // request on a slow connection, and the user would see a spurious error.
  const remaining = accessTokenRemainingMs();
  if (!options.anonymous && tokens.refresh && remaining !== null && remaining < 60_000) {
    await refreshSession();
  }

  /** A transport failure must still reach the UI as a Persian ApiError. */
  const request = async (authorization: string | null): Promise<Response> => {
    try {
      return await rawRequest(path, options, authorization);
    } catch (error) {
      // A caller-driven abort (screen unmount, replaced query) is not a failure.
      if (options.signal?.aborted) throw error;
      throw new ApiError(NETWORK_ERROR_MESSAGE, 0, "NETWORK_ERROR");
    }
  };

  let response = await request(options.anonymous ? null : tokens.access);

  if (response.status === 401 && !options.anonymous && !options.noRetry) {
    const refreshed = await refreshSession();
    if (refreshed) {
      response = await request(tokens.access);
    } else {
      await clearTokens();
      onSessionExpired?.();
    }
  }

  const text = await response.text();
  let parsed: unknown = null;
  if (text) {
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = text;
    }
  }

  if (!response.ok) {
    if (response.status === 426) onUpdateRequired?.(parsed);
    const body = unwrapErrorBody(parsed);
    const retryAfterSeconds =
      parseRetryAfterHeader(response.headers.get("retry-after")) ?? retryAfterFromBody(body);
    throw new ApiError(
      messageFromBody(parsed, response.status),
      response.status,
      typeof body.code === "string" ? body.code : undefined,
      body.field_errors,
      retryAfterSeconds ?? undefined,
    );
  }

  return (parsed ?? null) as T;
}
