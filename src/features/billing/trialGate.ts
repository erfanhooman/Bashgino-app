/**
 * Billing trial gate — display only.
 *
 * The one-trial-per-verified-phone rule lives on the server. This module reads
 * the verdict the API already computed (`trial_eligibility` first, legacy
 * `trial_available` / `trial_reason` second) and turns it into pre-click copy.
 * It must never compare phones, dates or subscriptions to decide eligibility.
 */
import type { TrialEligibility } from "@bashgino/types";

import { ApiError } from "@/services/api/client";
import { trialBlockedMessage } from "@/services/api/endpoints";

export interface TrialVerdictSource {
  trial_available?: boolean;
  trial_eligibility?: TrialEligibility;
  trial_reason?: string;
}

export interface TrialGate {
  available: boolean;
  reason: string | null;
  /** Persian hint shown before the tap; null while the trial is available. */
  hint: string | null;
}

/**
 * The plans payload is phone-scoped, so it wins. When it has not loaded (or
 * omits the verdict) the workspace subscription's server fields are still a
 * cheaper hint than letting the user tap a button that will 409.
 */
export function resolveTrialGate(
  plans: TrialVerdictSource | null | undefined,
  subscription?: TrialVerdictSource | null,
): TrialGate {
  const verdict =
    plans?.trial_eligibility?.eligible ??
    plans?.trial_available ??
    subscription?.trial_eligibility?.eligible ??
    subscription?.trial_available;

  const available = verdict !== false;
  const reason =
    plans?.trial_eligibility?.reason ??
    plans?.trial_reason ??
    subscription?.trial_eligibility?.reason ??
    subscription?.trial_reason ??
    null;

  return {
    available,
    reason,
    hint: available ? null : trialBlockedMessage(reason),
  };
}

/**
 * A blocked activation (409) must show the server's `message_fa` verbatim: it
 * carries the authoritative reason for *this* phone. `trialBlockedMessage` is
 * only a translation aid for pre-click hints and never overrides the response.
 */
export function trialActivationErrorCopy(err: unknown): string {
  if (err instanceof ApiError && err.message) return err.message;
  return "فعال‌سازی دوره آزمایشی ناموفق بود.";
}
