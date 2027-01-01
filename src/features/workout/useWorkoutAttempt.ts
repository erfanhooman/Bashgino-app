/**
 * Live workout attempt controller (card #161) for the Android app — the mobile
 * counterpart of the web `useWorkoutAttempt` hook.
 *
 * Contract:
 * - `status` is derived: `completed` when the day endpoint returned a COMPLETED
 *   session; `in_progress` when a draft exists (server draft or local backup);
 *   `pending` otherwise.
 * - `save()` is called only for real progress (completed set or edited
 *   weight/reps/duration/notes): flips to `in_progress`, writes AsyncStorage
 *   immediately, debounces (400 ms) the draft PUT.
 * - Timers, dialogs and open sheets never call `save()`.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { randomUUID } from "expo-crypto";

import type { FlowExercise } from "@bashgino/domain";
import type { WorkoutDaySession } from "@bashgino/types";

import { discardWorkoutDraft, saveWorkoutDraft } from "@/services/api/endpoints";

import {
  DRAFT_DEBOUNCE_MS,
  clearStoredDraft,
  draftFromSession,
  readStoredDraft,
  resolveDraft,
  toDraftApiSets,
  writeStoredDraft,
  type DraftSet,
  type WorkoutDraft,
} from "./workoutDraft";

export type WorkoutAttemptStatus = "pending" | "in_progress" | "completed";

export interface DraftSaveInput {
  sets?: DraftSet[];
  optionalManualDurationMin?: number | null;
  notes?: string;
}

export interface WorkoutAttemptController {
  status: WorkoutAttemptStatus;
  draft: WorkoutDraft | null;
  /** True until the stored/server draft has been resolved (show a skeleton). */
  hydrating: boolean;
  sessionId: string;
  startedAt: string | null;
  begin: (startedAt?: string) => string;
  save: (input: DraftSaveInput) => void;
  flush: () => Promise<void>;
  discard: () => Promise<void>;
  clearLocal: () => void;
}

export function useWorkoutAttempt(args: {
  orgId: string | null;
  dayId: string;
  date: string;
  planDayId: string | null;
  serverSession: WorkoutDaySession | null | undefined;
  ready: boolean;
  exercises: FlowExercise[];
}): WorkoutAttemptController {
  const { orgId, dayId, date, planDayId, serverSession, ready, exercises } = args;
  const exercisesRef = useRef(exercises);
  useEffect(() => {
    exercisesRef.current = exercises;
  });
  const orgIdRef = useRef(orgId);
  useEffect(() => {
    orgIdRef.current = orgId;
  });
  const planDayIdRef = useRef(planDayId);
  useEffect(() => {
    planDayIdRef.current = planDayId;
  });

  const [status, setStatus] = useState<WorkoutAttemptStatus>("pending");
  const [draft, setDraft] = useState<WorkoutDraft | null>(null);
  const [startedAt, setStartedAt] = useState<string | null>(null);
  const [hydrating, setHydrating] = useState(true);

  const draftRef = useRef<WorkoutDraft | null>(null);
  const startedAtRef = useRef<string | null>(null);
  const [sessionId, setSessionId] = useState<string>(() => randomUUID());
  const sessionIdRef = useRef(sessionId);
  useEffect(() => {
    sessionIdRef.current = sessionId;
  }, [sessionId]);
  const resolvedKeyRef = useRef<string>("");
  const versionRef = useRef(0);
  const syncedVersionRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const chainRef = useRef<Promise<void>>(Promise.resolve());

  const sendLatest = useCallback((): Promise<void> => {
    chainRef.current = chainRef.current.then(async () => {
      const current = draftRef.current;
      const orgIdNow = orgIdRef.current;
      const dayIdNow = planDayIdRef.current;
      if (!current || !orgIdNow || !dayIdNow) return;
      const version = versionRef.current;
      try {
        await saveWorkoutDraft(orgIdNow, {
          client_session_uuid: current.sessionId,
          plan_day_id: dayIdNow,
          started_at: current.startedAt,
          duration_minutes: current.optionalManualDurationMin,
          client_notes: current.notes || "",
          sets: toDraftApiSets(current.sets, exercisesRef.current),
        });
        syncedVersionRef.current = version;
      } catch {
        // Offline / transient: AsyncStorage keeps the draft; the next change
        // (or flush) resends the latest snapshot.
      }
    });
    return chainRef.current;
  }, []);

  const scheduleSave = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      void sendLatest();
    }, DRAFT_DEBOUNCE_MS);
  }, [sendLatest]);

  useEffect(() => {
    if (!ready) return;
    const resolvedKey = `${dayId}|${date}|${serverSession?.id ?? ""}|${serverSession?.status ?? ""}|${serverSession?.updated_at ?? ""}`;
    if (resolvedKeyRef.current === resolvedKey) return;
    resolvedKeyRef.current = resolvedKey;
    let cancelled = false;
    setHydrating(true);

    void (async () => {
      if (serverSession?.status === "COMPLETED") {
        await clearStoredDraft(dayId, date);
        if (cancelled) return;
        draftRef.current = null;
        setDraft(null);
        setStatus("completed");
        startedAtRef.current = null;
        setStartedAt(null);
        setHydrating(false);
        return;
      }

      let local: WorkoutDraft | null = null;
      try {
        local = await readStoredDraft(dayId, date);
      } catch {
        local = null;
      }
      if (cancelled) return;

      const server = draftFromSession(serverSession, dayId, date);
      const { draft: resolved, source } = resolveDraft(
        local,
        server,
        serverSession?.updated_at ?? null,
      );
      if (resolved) {
        draftRef.current = resolved;
        setDraft(resolved);
        setStatus("in_progress");
        startedAtRef.current = resolved.startedAt;
        setStartedAt(resolved.startedAt);
        sessionIdRef.current = resolved.sessionId;
        setSessionId(resolved.sessionId);
        void writeStoredDraft(resolved);
        if (source === "local") {
          versionRef.current += 1;
          scheduleSave();
        }
      } else {
        draftRef.current = null;
        setDraft(null);
        setStatus("pending");
        startedAtRef.current = null;
        setStartedAt(null);
      }
      setHydrating(false);
    })();

    return () => {
      cancelled = true;
    };
  }, [ready, dayId, date, serverSession, scheduleSave]);

  const begin = useCallback((value?: string) => {
    if (startedAtRef.current) return startedAtRef.current;
    const next = value ?? new Date().toISOString();
    startedAtRef.current = next;
    setStartedAt(next);
    return next;
  }, []);

  const save = useCallback(
    (input: DraftSaveInput) => {
      const now = new Date().toISOString();
      const base = draftRef.current;
      const started = base?.startedAt ?? startedAtRef.current ?? now;
      if (!startedAtRef.current) {
        startedAtRef.current = started;
        setStartedAt(started);
      }
      const next: WorkoutDraft = {
        sessionId: base?.sessionId || sessionIdRef.current,
        dayId,
        date,
        status: "in_progress",
        startedAt: started,
        lastUpdatedAt: now,
        optionalManualDurationMin:
          input.optionalManualDurationMin !== undefined
            ? input.optionalManualDurationMin
            : (base?.optionalManualDurationMin ?? null),
        notes: input.notes !== undefined ? input.notes : (base?.notes ?? ""),
        sets: input.sets !== undefined ? input.sets : (base?.sets ?? []),
      };
      draftRef.current = next;
      setDraft(next);
      setStatus("in_progress");
      versionRef.current += 1;
      void writeStoredDraft(next);
      scheduleSave();
    },
    [date, dayId, scheduleSave],
  );

  const flush = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!draftRef.current || syncedVersionRef.current >= versionRef.current) return;
    await sendLatest();
  }, [sendLatest]);

  const discard = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const current = draftRef.current;
    await clearStoredDraft(dayId, date);
    draftRef.current = null;
    setDraft(null);
    setStatus("pending");
    startedAtRef.current = null;
    setStartedAt(null);
    versionRef.current = 0;
    syncedVersionRef.current = 0;
    if (current && orgIdRef.current) {
      try {
        await discardWorkoutDraft(orgIdRef.current, current.sessionId);
      } catch {
        // A draft that never reached the server has nothing to discard.
      }
    }
  }, [date, dayId]);

  const clearLocal = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    void clearStoredDraft(dayId, date);
    draftRef.current = null;
    setDraft(null);
    versionRef.current = 0;
    syncedVersionRef.current = 0;
  }, [date, dayId]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
        void sendLatest();
      }
    };
  }, [sendLatest]);

  return {
    status,
    draft,
    hydrating,
    sessionId: draft?.sessionId ?? sessionId,
    startedAt,
    begin,
    save,
    flush,
    discard,
    clearLocal,
  };
}
