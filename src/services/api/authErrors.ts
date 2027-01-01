/**
 * Login failure → UI branch.
 *
 * The screen must react to the transport class, not to prose: an anonymous 401
 * is a rejected password, 429 is a lockout with a server-provided countdown,
 * 503 is an outage, and status 0 never reached the API at all. Each branch has
 * deterministic Persian copy so a bare (envelope-less) body cannot leak an
 * English default into the form.
 */
import { toPersianDigits } from "@bashgino/domain";

import {
  ApiError,
  AUTH_INVALID_CREDENTIALS_MESSAGE,
  NETWORK_ERROR_MESSAGE,
  RATE_LIMITED_MESSAGE,
  SERVICE_UNAVAILABLE_MESSAGE,
} from "./client";

export type LoginField = "identifier" | "password";

export interface LoginFailure {
  message: string;
  /** When set, the copy belongs under that input instead of the form banner. */
  field: LoginField | null;
  /** Seconds until a 429 lockout expires; null for every other failure. */
  retryAfterSeconds: number | null;
}

export function rateLimitedMessage(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return RATE_LIMITED_MESSAGE;
  return `تعداد تلاش‌های ناموفق زیاد است. لطفاً ${toPersianDigits(seconds)} ثانیه دیگر دوباره تلاش کنید.`;
}

export function loginFailure(err: unknown): LoginFailure {
  if (!(err instanceof ApiError)) {
    return {
      message: "ورود انجام نشد. لطفاً دوباره تلاش کنید.",
      field: null,
      retryAfterSeconds: null,
    };
  }

  if (err.status === 0) {
    return { message: NETWORK_ERROR_MESSAGE, field: null, retryAfterSeconds: null };
  }

  if (err.status === 401) {
    // Wrong password (or unknown phone — the backend deliberately does not
    // distinguish). Mark the password field so the red border lands where the
    // user must look, and keep the standard invalid-credentials copy.
    return {
      message: AUTH_INVALID_CREDENTIALS_MESSAGE,
      field: "password",
      retryAfterSeconds: null,
    };
  }

  if (err.status === 429) {
    const seconds = err.retryAfterSeconds ?? null;
    return {
      message: rateLimitedMessage(seconds),
      field: null,
      retryAfterSeconds: seconds,
    };
  }

  if (err.status === 503) {
    return { message: SERVICE_UNAVAILABLE_MESSAGE, field: null, retryAfterSeconds: null };
  }

  return { message: err.message, field: null, retryAfterSeconds: null };
}
