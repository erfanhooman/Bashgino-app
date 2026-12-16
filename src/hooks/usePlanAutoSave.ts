/**
 * Server auto-save controller for the reusable-plan builder (mobile).
 *
 * Mirrors `frontend/src/hooks/usePlanAutoSave.ts`: the editor no longer keeps
 * a local draft nor asks the coach to press Save; every committed edit is
 * pushed to `PATCH /plan-templates/<id>/` once it settles.
 *
 * This hook owns timing/queueing/status only — the screen owns the form state
 * and the request itself:
 *  - nothing is written before `enabled` (hydration finished, plan editable);
 *  - nothing is written while `valid` is false — the status reports the blocked
 *    state instead of firing a request the API would answer with a 400;
 *  - a write in flight is never raced: edits during it coalesce into one
 *    follow-up write;
 *  - a failed write flags the content unsaved and offers `retry()`; a later
 *    edit re-arms the debounce on its own.
 */
import { startTransition, useCallback, useEffect, useRef, useState } from "react";

/** Idle window after the last edit before the PATCH fires. */
export const PLAN_AUTOSAVE_DELAY_MS =
  typeof process !== "undefined" && process.env.NODE_ENV === "test" ? 40 : 1000;

export type PlanAutoSaveState = "idle" | "pending" | "saving" | "saved" | "blocked" | "error";

export interface PlanAutoSaveOptions {
  /** False before hydration and for read-only plans: nothing is written. */
  enabled: boolean;
  /** True when the edit surface passes its own validation. */
  valid: boolean;
  /** Server-payload fingerprint; equality with the last write means clean. */
  signature: string;
  /** Performs the write; throws an Error whose `.message` is user-facing. */
  save: () => Promise<void>;
  delayMs?: number;
}

export interface PlanAutoSave {
  state: PlanAutoSaveState;
  error: string | null;
  /** True while the editor differs from the last persisted payload. */
  unsaved: boolean;
  /** Retry the failed write immediately. */
  retry: () => void;
  /**
   * Persist now and wait for the outcome (used before the assignment write so
   * the trainee copies never sync a stale template). Resolves true when the
   * server holds the current payload — or when there was nothing to write.
   */
  flush: () => Promise<boolean>;
}

function toMessage(error: unknown): string {
  return error instanceof Error && error.message.trim()
    ? error.message
    : "ذخیره خودکار انجام نشد؛ دوباره تلاش کنید.";
}

/** Persian status line for the editor badge. */
export function planAutoSaveMessage(state: PlanAutoSaveState): string {
  switch (state) {
    case "pending":
    case "saving":
      return "در حال ذخیره تغییرات…";
    case "saved":
      return "همه تغییرات ذخیره شد.";
    case "blocked":
      return "برای ذخیره خودکار، خطاهای برنامه را برطرف کنید.";
    case "error":
      return "ذخیره خودکار انجام نشد.";
    default:
      return "همه تغییرات ذخیره شده است.";
  }
}

export function usePlanAutoSave({
  enabled,
  valid,
  signature,
  save,
  delayMs = PLAN_AUTOSAVE_DELAY_MS,
}: PlanAutoSaveOptions): PlanAutoSave {
  const [savedSignature, setSavedSignature] = useState<string | null>(null);
  const [state, setState] = useState<PlanAutoSaveState>("idle");
  const [error, setError] = useState<string | null>(null);

  const enabledRef = useRef(enabled);
  const validRef = useRef(valid);
  const signatureRef = useRef(signature);
  const saveRef = useRef(save);

  const savedRef = useRef<string | null>(null);
  const failedRef = useRef<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const inFlightRef = useRef<Promise<boolean> | null>(null);
  const queuedRef = useRef(false);
  const mountedRef = useRef(true);

  // Mirror the latest props into refs after each commit: timers and awaited
  // writes read them long after the render that scheduled them.
  useEffect(() => {
    enabledRef.current = enabled;
    validRef.current = valid;
    signatureRef.current = signature;
    saveRef.current = save;
  });

  const cancelTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // A fresh hydration (or a locked/read-only mount) starts a new baseline: the
  // first enabled render's payload is what the server holds.
  useEffect(() => {
    cancelTimer();
    inFlightRef.current = null;
    queuedRef.current = false;
    failedRef.current = null;
    // A transition keeps the reset out of the synchronous cascade the
    // react-hooks/set-state-in-effect rule forbids.
    startTransition(() => {
      setError(null);
      if (!enabled) {
        savedRef.current = null;
        setSavedSignature(null);
        setState("idle");
        return;
      }
      savedRef.current = signatureRef.current;
      setSavedSignature(signatureRef.current);
      setState("idle");
    });
  }, [enabled, cancelTimer]);

  const perform = useCallback((): Promise<boolean> => {
    const run = async (): Promise<boolean> => {
      if (inFlightRef.current) {
        queuedRef.current = true;
        const settled = await inFlightRef.current;
        if (!queuedRef.current) return settled;
        queuedRef.current = false;
        if (!enabledRef.current || !validRef.current) return settled;
        if (signatureRef.current === savedRef.current) return settled;
        return run();
      }
      if (!enabledRef.current) return false;
      const target = signatureRef.current;
      if (target === savedRef.current) return true;
      if (!validRef.current) {
        if (mountedRef.current) setState("blocked");
        return false;
      }

      cancelTimer();
      failedRef.current = null;
      setError(null);
      setState("saving");

      const attempt = (async (): Promise<boolean> => {
        try {
          await saveRef.current();
          savedRef.current = target;
          if (mountedRef.current) {
            setSavedSignature(target);
            const current = signatureRef.current;
            if (current === target) {
              setState("saved");
            } else {
              setState(validRef.current ? "pending" : "blocked");
            }
          }
          return true;
        } catch (err: unknown) {
          if (mountedRef.current) {
            failedRef.current = target;
            setError(toMessage(err));
            setState("error");
          }
          return false;
        } finally {
          inFlightRef.current = null;
        }
      })();

      inFlightRef.current = attempt;
      return attempt;
    };
    return run();
  }, [cancelTimer]);

  // The debounce. `signature` changes on every content edit; `savedSignature`
  // changes when a write lands; `valid`/`enabled` gate the send.
  useEffect(() => {
    if (!enabled) return;
    // The baseline is established by the effect above; until then there is
    // nothing to compare against (and a fresh plan must not write on open).
    if (savedSignature === null) return;
    if (signature === savedSignature) {
      // An edit reverted before the timer fired (or a clean re-render).
      cancelTimer();
      startTransition(() => setState((current) => (current === "saved" ? "saved" : "idle")));
      return;
    }
    if (!valid) {
      cancelTimer();
      startTransition(() => setState((current) => (current === "saving" ? current : "blocked")));
      return;
    }
    // A failed attempt for this exact signature waits for retry() or a new
    // edit instead of hammering the API on every render.
    if (failedRef.current === signature) return;
    startTransition(() => setState((current) => (current === "saving" ? current : "pending")));
    cancelTimer();
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void perform();
    }, delayMs);
    return cancelTimer;
  }, [enabled, valid, signature, savedSignature, delayMs, cancelTimer, perform]);

  useEffect(() => cancelTimer, [cancelTimer]);

  const retry = useCallback(() => {
    failedRef.current = null;
    setError(null);
    cancelTimer();
    void perform();
  }, [cancelTimer, perform]);

  const flush = useCallback(async (): Promise<boolean> => {
    cancelTimer();
    if (!enabledRef.current) return false;
    if (signatureRef.current === savedRef.current) return true;
    if (!validRef.current) {
      if (mountedRef.current) setState("blocked");
      return false;
    }
    return perform();
  }, [cancelTimer, perform]);

  const effectiveSaved = savedSignature ?? signature;
  const unsaved = enabled && effectiveSaved !== signature;

  return { state, error, unsaved, retry, flush };
}
