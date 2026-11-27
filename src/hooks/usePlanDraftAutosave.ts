/**
 * Builder autosave + draft recovery — the mobile half of card #44.
 *
 * A direct port of the web hook (`frontend/src/hooks/usePlanDraftAutosave.ts`)
 * onto AsyncStorage: the editor mirrors its draft on every change (debounced),
 * under the same `bashgino_plan_draft_<templateId>` key the web client writes,
 * and offers it back after an accidental close, a crash or a lost connection.
 * An explicit save (or the quiet "discard draft" action) removes the entry: the
 * server is the source of truth again.
 *
 * Differences from the web port, all forced by the phone:
 *
 * - the payload is schema `v: 1` and carries the whole editor state (`meta`,
 *   `scheduleMode`, `assignees`), because the mobile editor owns all four and a
 *   reload must restore exactly what the coach saw;
 * - writes only start once the editor holds the server document for this
 *   template (`hydrated`), so a query that resolves late can never store the
 *   previous screen's days under the new template's key;
 * - a pending debounce is flushed on unmount, so closing the screen inside the
 *   800 ms window still leaves a recoverable draft.
 *
 * Only plain JSON travels here — day/exercise *draft* shapes, never library
 * objects or artwork. Reject rules (foreign id, bad date, past TTL, unknown
 * version, bad shape) live in `readPlanDraftSnapshot` in @bashgino/domain; a
 * rejected entry is deleted and never thrown.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import { startTransition, useCallback, useEffect, useRef, useState } from "react";

import {
  PLAN_DRAFT_AUTOSAVE_DELAY_MS,
  PLAN_DRAFT_VERSION,
  planDraftStorageKey,
  readPlanDraftSnapshot,
  type PlanDayDraft,
  type PlanDraftSnapshot,
  type PlanTemplateMetaDraft,
  type ScheduleMode,
} from "@bashgino/domain";

/** The editor state a draft mirrors. */
export interface PlanDraftContent {
  days: PlanDayDraft[];
  meta: PlanTemplateMetaDraft;
  scheduleMode: ScheduleMode;
  assignees: string[];
}

/**
 * Content fingerprint for "is the stored draft actually different from what the
 * server just returned?".
 *
 * Local row ids, the collapse state and derived exercise metadata (names, muscle
 * and equipment labels) are excluded: the server rehydrates those, and the
 * exercise dataset may have been refreshed since the draft was written. A draft
 * whose fingerprint matches the server document has nothing to recover and is
 * never offered.
 */
export function planDraftSignature(content: PlanDraftContent): string {
  return JSON.stringify({
    meta: [content.meta.name, content.meta.goal, content.meta.customGoal, content.meta.description],
    scheduleMode: content.scheduleMode,
    assignees: [...content.assignees].sort(),
    days: content.days.map((day) => [
      day.name,
      day.weekday,
      day.scheduledDate,
      day.exercises.map((exercise) => [
        exercise.exerciseId,
        exercise.sets,
        exercise.reps,
        exercise.repsList,
        exercise.supersetGroup,
        exercise.durationSeconds,
        exercise.weightKg,
        exercise.rpe,
        exercise.restSeconds,
        exercise.tempo,
        exercise.instructions,
      ]),
    ]),
  });
}

export interface PlanDraftAutosaveOptions extends PlanDraftContent {
  /** The plan being edited; empty disables persistence. */
  templateId: string;
  /** Only persist once the coach actually changed something. */
  dirty: boolean;
  /** True once the editor holds the server document for `templateId`. */
  hydrated: boolean;
  /** Master switch — read-only viewers pass false. */
  enabled?: boolean;
}

export interface PlanDraftAutosave {
  /** A recoverable draft from a previous interrupted session, if any. */
  snapshot: PlanDraftSnapshot | null;
  /** Last time the current content was persisted (null = nothing stored). */
  lastSavedAt: string | null;
  /** True while a debounced write is still pending. */
  pending: boolean;
  /** Stop mirroring without deleting (used while a restore is applied). */
  pause: () => void;
  /** Resume mirroring after a `pause`. */
  resume: () => void;
  /** Forget the stored draft — call on an explicit save or discard. */
  clear: () => void;
  /** Forget the offered recovery without applying it (session only). */
  dismiss: () => void;
  /** Re-check storage (e.g. after another session wrote). */
  refresh: () => void;
}

type PendingDraft = PlanDraftContent & { templateId: string };

async function readRaw(templateId: string): Promise<string | null> {
  try {
    return await AsyncStorage.getItem(planDraftStorageKey(templateId));
  } catch {
    // Storage unavailable (blocked/private): the editor keeps working.
    return null;
  }
}

async function removeRaw(templateId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(planDraftStorageKey(templateId));
  } catch {
    // Ignore: there is nothing else the editor can do about it.
  }
}

function writeRecord(record: PendingDraft): Promise<PlanDraftSnapshot> {
  const snapshot: PlanDraftSnapshot = {
    ...record,
    v: PLAN_DRAFT_VERSION,
    savedAt: new Date().toISOString(),
  };
  return AsyncStorage.setItem(
    planDraftStorageKey(record.templateId),
    JSON.stringify(snapshot),
  ).then(() => snapshot);
}

/**
 * @param options.templateId  The plan being edited; empty disables persistence.
 * @param options.days        The live draft content to mirror into storage.
 * @param options.dirty       Gates the very first write, so merely opening the
 *                            editor never stores over a recovery.
 * @param options.hydrated    Gates every write until the server document for
 *                            this template is the state being mirrored.
 * @param options.enabled     Master switch (read-only viewers pass false).
 */
export function usePlanDraftAutosave({
  templateId,
  days,
  meta,
  scheduleMode,
  assignees,
  dirty,
  hydrated,
  enabled = true,
}: PlanDraftAutosaveOptions): PlanDraftAutosave {
  const [snapshot, setSnapshot] = useState<PlanDraftSnapshot | null>(null);
  const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const pausedRef = useRef(false);
  const clearedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const signatureRef = useRef("");
  /**
   * The record a scheduled debounce would write. Kept so an unmount can flush
   * it: a coach who taps back inside the 800 ms window still recovers.
   */
  const pendingRecordRef = useRef<PendingDraft | null>(null);

  // A fresh template (or a fresh login) offers whatever the last session left.
  useEffect(() => {
    signatureRef.current = "";
    clearedRef.current = false;
    pausedRef.current = false;
    pendingRecordRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (!templateId || !enabled) {
      // Nothing to read: the editor is locked (read-only, still loading, or a
      // plan without an id). A transition keeps the reset out of the
      // synchronous cascade the effect lint forbids.
      startTransition(() => {
        setSnapshot(null);
        setLastSavedAt(null);
        setPending(false);
      });
      return;
    }
    let alive = true;
    void (async () => {
      const raw = await readRaw(templateId);
      const { snapshot: found, remove } = readPlanDraftSnapshot(raw, templateId);
      // A rejected entry is never ours to keep: drop it, then tell nobody.
      if (remove) await removeRaw(templateId);
      if (!alive) return;
      // Past the `await`, so these are asynchronous updates — a template switch
      // starts with a clean "last saved" and no pending indicator.
      setSnapshot(found);
      setLastSavedAt(null);
      setPending(false);
    })();
    return () => {
      alive = false;
    };
  }, [templateId, enabled]);

  // Mirror content changes, debounced. Both gates are load-bearing: `dirty`
  // keeps an untouched editor from overwriting a recovery, and `hydrated` keeps
  // a late query from storing one template's days under another's id.
  useEffect(() => {
    if (!templateId || !enabled || !hydrated || !dirty || pausedRef.current) return;
    let signature: string;
    try {
      signature = planDraftSignature({ days, meta, scheduleMode, assignees });
    } catch {
      return;
    }
    if (signature === signatureRef.current) return;
    signatureRef.current = signature;
    clearedRef.current = false;
    pendingRecordRef.current = { templateId, days, meta, scheduleMode, assignees };
    setPending(true);
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => {
      timerRef.current = null;
      const record = pendingRecordRef.current;
      pendingRecordRef.current = null;
      if (!record) return;
      void writeRecord(record)
        .then((written) => setLastSavedAt(written.savedAt))
        .catch(() => {
          // Storage full or blocked (private mode): the editor keeps working,
          // it just cannot recover after a crash. Never break the save flow.
        })
        .finally(() => setPending(false));
    }, PLAN_DRAFT_AUTOSAVE_DELAY_MS);
    // No cleanup on purpose: the timer is replaced only when the content really
    // changed (the signature check above), so an unrelated re-render cannot
    // silently drop the pending write. Unmount is handled separately below.
  }, [templateId, enabled, hydrated, dirty, days, meta, scheduleMode, assignees]);

  // Last chance: flush a debounce that never fired. `clear()`/`pause()` drop the
  // pending record first, so a save that navigates away cannot resurrect a
  // draft it just deleted.
  useEffect(
    () => () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      const record = pendingRecordRef.current;
      pendingRecordRef.current = null;
      if (!record || clearedRef.current || pausedRef.current) return;
      void writeRecord(record).catch(() => undefined);
    },
    [],
  );

  const pause = useCallback(() => {
    pausedRef.current = true;
    pendingRecordRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPending(false);
  }, []);

  const resume = useCallback(() => {
    pausedRef.current = false;
  }, []);

  const clear = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    pendingRecordRef.current = null;
    clearedRef.current = true;
    signatureRef.current = "";
    setPending(false);
    setLastSavedAt(null);
    setSnapshot(null);
    if (templateId) void removeRaw(templateId);
  }, [templateId]);

  const dismiss = useCallback(() => setSnapshot(null), []);

  const refresh = useCallback(() => {
    if (!templateId || !enabled) return;
    void (async () => {
      const raw = await readRaw(templateId);
      const { snapshot: found, remove } = readPlanDraftSnapshot(raw, templateId);
      if (remove) await removeRaw(templateId);
      setSnapshot(found);
    })();
  }, [templateId, enabled]);

  return { snapshot, lastSavedAt, pending, pause, resume, clear, dismiss, refresh };
}
