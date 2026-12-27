import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowRight, Plus, Users } from "lucide-react-native";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, EmptyState, MetaChip, SectionHeader } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import ActivePlanConflictSheet, {
  conflictListFromError,
  type ActivePlanConflict,
} from "@/features/training/ActivePlanConflictSheet";
import { PlanDayCard } from "@/features/training/PlanDayCard";
import { BuilderExerciseWizardSheet } from "@/features/training/BuilderExerciseWizardSheet";
import { ScheduleModePicker } from "@/features/training/ScheduleModePicker";
import { claimBuilderTab, resolveBuilderTabIntent } from "@/features/training/builderTab";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { usePlanAutoSave } from "@/hooks/usePlanAutoSave";
import { useRequireRole } from "@/hooks/useRequireRole";
import * as api from "@/services/api/endpoints";
import { qk } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import {
  CUSTOM_GOAL,
  MAX_TRAINING_DAYS,
  TRAINING_GOALS,
  assignmentDiff,
  buildTemplatePayload,
  createDay,
  createExerciseDraft,
  duplicateDay,
  duplicateExercise,
  emptyTemplateMeta,
  goalLabel,
  hydrateTemplateDays,
  hydrateTemplateMeta,
  newSupersetGroup,
  nextFreeWeekday,
  normaliseScheduleDays,
  normaliseSupersetGroups,
  templateScheduleMode,
  toPersianDigits,
  validateTemplateMeta,
  validateWorkoutDays,
  type ExerciseLibraryItem,
  type PlanDayDraft,
  type PlanExerciseDraft,
  type PlanTemplateMetaDraft,
  type ScheduleMode,
} from "@bashgino/domain";

/**
 * Assignment failures are their own message: the content is already auto-saved
 * server-side, so only the trainee copies need a retry.
 */
function assignmentApplyErrorMessage(error: unknown): string {
  const reason =
    error instanceof Error && error.message.trim() ? error.message.trim() : "دوباره تلاش کنید.";
  return `اعمال تخصیص شاگردان انجام نشد: ${reason}`;
}

/**
 * Reusable training template editor.
 *
 * Same document contract as the web builder: meta + `days[]`, each day carrying
 * its exercises with the full prescription. Content auto-saves to the server
 * (debounced PATCH) once it validates; the trainee assignment stays an explicit
 * action because it creates copies and notifies trainees.
 */
export default function TrainingBuilderScreen() {
  useRequireRole(["COACH", "ORG_ADMIN"]);

  const theme = useTheme();
  const orgId = useOrgId();
  const { id, tab } = useLocalSearchParams<{
    id: string;
    new?: string;
    tab?: string | string[];
  }>();
  const templateId = typeof id === "string" ? id : undefined;
  const { show } = useSnackbar();
  const queryClient = useQueryClient();

  const query = usePlanTemplate(orgId, templateId);
  const clients = useClients(orgId);

  const [meta, setMeta] = useState<PlanTemplateMetaDraft>(emptyTemplateMeta());
  const [days, setDays] = useState<PlanDayDraft[]>([]);
  // The mode is preserved, never reset: the phone editor edits days, not the
  // plan's calendar shape (that toggle lives in the web Training Days tab).
  const [scheduleMode, setScheduleMode] = useState<ScheduleMode>("WEEKLY");
  const [metaOpen, setMetaOpen] = useState(false);
  const [metaSheetError, setMetaSheetError] = useState<string | null>(null);
  const [pickerDay, setPickerDay] = useState<string | null>(null);
  // One catalogue request for every exercise in the draft, so each row shows the
  // dataset illustration the web builder shows.
  const draftExerciseIds = days.flatMap((day) => day.exercises.map((row) => row.exerciseId));
  const catalogue = useExerciseCatalogueSlice(draftExerciseIds);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [serverAssignees, setServerAssignees] = useState<string[]>([]);
  const [assignBusy, setAssignBusy] = useState(false);
  const assignBusyRef = useRef(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  const [activeConflicts, setActiveConflicts] = useState<ActivePlanConflict[]>([]);
  // The id whose server document is currently in `days`/`meta`/`scheduleMode`/
  // `assignees`. A state (not a ref) because the auto-save hook has to render
  // with the bit: a write may only start once this equals the route id.
  const [hydratedId, setHydratedId] = useState<string | null>(null);

  // `null` while the template loads: the `info` shortcut has to wait for this
  // bit instead of assuming the coach may edit, so a read-only plan never pops
  // the meta sheet once the data lands. `readOnly` itself stays a boolean for
  // the rest of the screen.
  const readOnlySignal: boolean | null = query.data ? query.data.can_manage === false : null;
  const readOnly = readOnlySignal === true;

  // Library section shortcuts arrive as a one-shot `?tab=` param: info opens
  // the meta sheet (when the coach may edit), students/trainees opens the
  // assignment sheet, days is the default scroll (the phone editor is a single
  // scroll, not tabs), and anything unknown is a plain scroll too.
  const consumedTabRef = useRef(false);
  useEffect(() => {
    const intent = claimBuilderTab(consumedTabRef, resolveBuilderTabIntent(tab, readOnlySignal));
    if (intent === "meta") {
      // A synchronous setState here is the cascading render that
      // react-hooks/set-state-in-effect forbids; a transition is the minimal
      // way to open the sheet from a navigation input without that cascade.
      startTransition(() => setMetaOpen(true));
    } else if (intent === "assign") {
      startTransition(() => setAssignOpen(true));
    }
  }, [tab, readOnlySignal]);

  useEffect(() => {
    if (!query.data) return;
    if (hydratedId === query.data.id) return;
    // A transition, not a direct setState cascade: hydration is the "server
    // document landed" update, and the editor can take it one low-priority
    // render later (the same reason the `?tab=` shortcut below uses one).
    const template = query.data;
    startTransition(() => {
      setMeta(hydrateTemplateMeta(template));
      setDays(hydrateTemplateDays(template));
      setScheduleMode(templateScheduleMode(template));
      const ids = (template.assignments ?? []).map(
        (row: { client_profile: string; is_active?: boolean }) => row.client_profile,
      );
      setAssignees(ids);
      setServerAssignees(ids);
      setHydratedId(template.id);
    });
  }, [query.data, hydratedId]);

  // The exact PATCH body doubles as the dirty fingerprint: identical payloads
  // mean the server already holds what the coach sees.
  const payloadSignature = useMemo(
    () => JSON.stringify(buildTemplatePayload(meta, days, scheduleMode)),
    [meta, days, scheduleMode],
  );
  const metaValid = useMemo(() => validateTemplateMeta(meta).valid, [meta]);
  const daysValid = useMemo(
    () => validateWorkoutDays(days, { requireContent: false, scheduleMode }).valid,
    [days, scheduleMode],
  );

  const saveContent = useCallback(async () => {
    if (!orgId || !templateId) return;
    try {
      await api.updatePlanTemplate(
        orgId as string,
        templateId as string,
        buildTemplatePayload(meta, days, scheduleMode),
      );
    } catch (error: unknown) {
      const reason =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : "ذخیره تغییرات انجام نشد؛ دوباره تلاش کنید.";
      throw new Error(reason);
    }
    void queryClient.invalidateQueries({ queryKey: ["plan-templates", orgId] });
    void queryClient.invalidateQueries({ queryKey: qk.planTemplate(orgId, templateId) });
  }, [orgId, templateId, meta, days, scheduleMode, queryClient]);

  // No Save button and no local draft: edits persist to the server on their
  // own once they validate.
  const autoSave = usePlanAutoSave({
    enabled: readOnlySignal === false && hydratedId !== null && hydratedId === templateId,
    valid: metaValid && daysValid,
    signature: payloadSignature,
    save: saveContent,
  });
  const { flush: flushAutoSave } = autoSave;

  const patchDay = (dayKey: string, patch: Partial<PlanDayDraft>) => {
    if (patch.weekday !== undefined && scheduleMode === "FLEXIBLE" && patch.weekday !== null) {
      return;
    }
    setDays((current) => current.map((day) => (day.key === dayKey ? { ...day, ...patch } : day)));
  };

  const addDay = () => {
    if (days.length >= MAX_TRAINING_DAYS) return;
    setDays((current) =>
      current.length >= MAX_TRAINING_DAYS ? current : [...current, createDay(current, scheduleMode)],
    );
  };

  const handleScheduleModeChange = (mode: ScheduleMode) => {
    setDays((current) => normaliseScheduleDays(current, mode));
    setScheduleMode(mode);
  };

  const addExerciseDrafts = (dayKey: string, drafts: PlanExerciseDraft[]) => {
    setDays((current) =>
      current.map((day) =>
        day.key === dayKey
          ? { ...day, exercises: [...day.exercises, ...drafts.map((draft) => ({ ...draft }))] }
          : day,
      ),
    );
  };

  const patchExercise = (dayKey: string, exerciseKey: string, patch: Partial<PlanDayDraft["exercises"][number]>) => {
    setDays((current) =>
      current.map((day) =>
        day.key === dayKey
          ? {
              ...day,
              exercises: day.exercises.map((exercise) =>
                exercise.key === exerciseKey ? { ...exercise, ...patch } : exercise,
              ),
            }
          : day,
      ),
    );
  };

  /** Detach a set of rows from any group, or put them all in `group`. */
  const setExerciseGroup = (dayKey: string, exerciseKeys: string[], group: string | null) => {
    const keys = new Set(exerciseKeys);
    setDays((current) =>
      current.map((day) =>
        day.key === dayKey
          ? {
              ...day,
              exercises: normaliseSupersetGroups(
                day.exercises.map((exercise) =>
                  keys.has(exercise.key) ? { ...exercise, supersetGroup: group } : exercise,
                ),
              ),
            }
          : day,
      ),
    );
  };

  /**
   * Card #168: selected rows become one contiguous block at the first selected
   * row's position (relative order kept), then normalised to the shared
   * contiguous-block invariant.
   */
  const groupSuperset = (dayKey: string, exerciseKeys: string[]) => {
    if (new Set(exerciseKeys).size < 2) return null;
    const group = newSupersetGroup();
    const wanted = new Set(exerciseKeys);
    setDays((current) =>
      current.map((day) => {
        if (day.key !== dayKey) return day;
        const selected = day.exercises.filter((exercise) => wanted.has(exercise.key));
        if (selected.length < 2) return day;
        const firstIndex = day.exercises.findIndex((exercise) => wanted.has(exercise.key));
        const before = day.exercises
          .slice(0, firstIndex)
          .filter((exercise) => !wanted.has(exercise.key));
        const after = day.exercises
          .slice(firstIndex)
          .filter((exercise) => !wanted.has(exercise.key));
        const members = selected.map((exercise) => ({ ...exercise, supersetGroup: group }));
        return {
          ...day,
          exercises: normaliseSupersetGroups([...before, ...members, ...after]),
        };
      }),
    );
    return group;
  };

  const ungroupExercise = (dayKey: string, exerciseKey: string) => {
    setExerciseGroup(dayKey, [exerciseKey], null);
  };

  const dissolveSuperset = (dayKey: string, group: string) => {
    setDays((current) =>
      current.map((day) =>
        day.key === dayKey
          ? {
              ...day,
              exercises: day.exercises.map((exercise) =>
                exercise.supersetGroup === group ? { ...exercise, supersetGroup: null } : exercise,
              ),
            }
          : day,
      ),
    );
  };

  const clearDaySupersets = (dayKey: string) => {
    setDays((current) =>
      current.map((day) =>
        day.key === dayKey
          ? {
              ...day,
              exercises: day.exercises.map((exercise) => ({ ...exercise, supersetGroup: null })),
            }
          : day,
      ),
    );
  };

  /**
   * Link a row to the one above it: joins the previous row's group when it has
   * one (a third/fourth leg), otherwise starts a fresh two-row group.
   */
  const linkWithPrevious = (dayKey: string, exerciseKey: string) => {
    const day = days.find((entry) => entry.key === dayKey);
    if (!day) return;
    const index = day.exercises.findIndex((exercise) => exercise.key === exerciseKey);
    const previous = index > 0 ? day.exercises[index - 1] : null;
    if (!previous) return;
    if (previous.supersetGroup) {
      setExerciseGroup(dayKey, [exerciseKey], previous.supersetGroup);
      return;
    }
    groupSuperset(dayKey, [previous.key, exerciseKey]);
  };

  /**
   * The one explicit write left on the screen: reconciling who receives the
   * plan. Content is flushed first so the copies sync the payload on screen.
   */
  const applyAssignment = async (confirmSupersede = false) => {
    if (assignBusyRef.current) return;
    setAssignError(null);
    assignBusyRef.current = true;
    setAssignBusy(true);
    try {
      if (!readOnly) {
        const flushed = await flushAutoSave();
        if (!flushed) {
          setAssignError(
            "پیش از تخصیص شاگردان، خطاهای برنامه را برطرف کنید تا محتوای ذخیره‌شده به‌روز باشد.",
          );
          return;
        }
      }
      const before = assignmentDiff(serverAssignees, assignees);
      await api.setPlanTemplateAssignments(orgId as string, templateId as string, {
        client_profile_ids: assignees,
        sync_content: true,
        ...(confirmSupersede ? { confirm_supersede: true } : {}),
      });
      setServerAssignees(assignees);
      setActiveConflicts([]);
      setAssignOpen(false);
      void queryClient.invalidateQueries({ queryKey: qk.planTemplate(orgId, templateId ?? "") });
      void queryClient.invalidateQueries({ queryKey: ["plan-templates", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["clients", orgId] });
      show(
        before.added.length || before.removed.length
          ? "تخصیص شاگردان اعمال شد."
          : "تخصیص شاگردان تغییری نداشت.",
        "success",
      );
    } catch (error: unknown) {
      const conflicts = conflictListFromError(error);
      const code = (error as { code?: string } | null)?.code;
      if (code === "ACTIVE_PLAN_EXISTS" && conflicts.length > 0) {
        setActiveConflicts(conflicts);
        setAssignOpen(false);
      } else {
        setAssignError(assignmentApplyErrorMessage(error));
      }
    } finally {
      assignBusyRef.current = false;
      setAssignBusy(false);
    }
  };

  if (query.isLoading) {
    return (
      <AppScreen showHeader={false} contentContainerStyle={{ gap: theme.spacing.md }}>
        <SkeletonCard rows={5} />
      </AppScreen>
    );
  }

  if (query.isError || !query.data) {
    return (
      <AppScreen showHeader={false}>
        <ErrorState message="دریافت برنامه تمرینی ناموفق بود." onRetry={() => void query.refetch()} />
        <Button label="بازگشت" variant="ghost" onPress={() => router.back()} />
      </AppScreen>
    );
  }

  const exerciseCount = days.reduce((total, day) => total + day.exercises.length, 0);
  const diff = assignmentDiff(serverAssignees, assignees);
  return (
    <AppScreen
      showHeader={false}
      refreshing={query.isRefetching}
      onRefresh={() => void query.refetch()}
      contentContainerStyle={{ gap: theme.spacing.md }}
    >
      <Button
        label="بازگشت"
        variant="ghost"
        size="sm"
        icon={ArrowRight}
        onPress={() => {
          // The pending edit keeps its PATCH in flight while the screen pops.
          void flushAutoSave();
          router.back();
        }}
        style={{ alignSelf: "flex-start" }}
      />

      <View style={{ gap: 4 }}>
        <AppText variant="display" weight="extrabold" numberOfLines={2}>
          {meta.name || "برنامه بدون عنوان"}
        </AppText>
        <AppText variant="caption" tone="secondary" numberOfLines={2}>
          {meta.goal ? goalLabel(meta.goal, meta.customGoal) : "بدون هدف ثبت‌شده"}
          {meta.description ? ` · ${meta.description}` : ""}
        </AppText>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
          {exerciseCount > 0 ? <Badge label="آماده تخصیص" tone="success" /> : <Badge label="ناقص" tone="warning" />}
          {readOnly ? <Badge label="فقط مشاهده" tone="neutral" /> : null}
        </View>
      </View>

      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          <MetaChip label={`${toPersianDigits(days.length)} روز`} />
          <MetaChip label={`${toPersianDigits(exerciseCount)} حرکت`} />
          <MetaChip label={`${toPersianDigits(serverAssignees.length)} ورزشکار`} />
        </View>

        {readOnly ? (
          <AppText variant="caption" tone="muted">
            این برنامه توسط مربی دیگری ساخته شده است؛ فقط می‌توانید آن را ببینید و تخصیص دهید.
          </AppText>
        ) : (
          <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
            <Button label="ویرایش اطلاعات" variant="secondary" size="sm" onPress={() => setMetaOpen(true)} />
            <Button
              label="تخصیص به ورزشکاران"
              variant="secondary"
              size="sm"
              icon={Users}
              onPress={() => {
                setAssignError(null);
                setAssignOpen(true);
              }}
            />
          </View>
        )}
      </Card>

      <ScheduleModePicker
        value={scheduleMode}
        onChange={handleScheduleModeChange}
        disabled={readOnly}
      />

      <View style={{ gap: theme.spacing.sm }}>
        <SectionHeader title="روزهای تمرینی" hint={`${toPersianDigits(days.length)} روز`} />
        {days.length === 0 ? (
          <EmptyState
            title="این برنامه هنوز روز تمرینی ندارد"
            description="یک روز اضافه کنید و حرکات آن را انتخاب کنید."
            action={readOnly ? undefined : <Button label="افزودن روز" icon={Plus} onPress={addDay} />}
          />
        ) : (
          days.map((day, index) => (
            <PlanDayCard
              key={day.key}
              day={day}
              index={index}
              readOnly={readOnly}
              scheduleMode={scheduleMode}
              canMoveUp={index > 0}
              canMoveDown={index < days.length - 1}
              onPatch={(patch) => patchDay(day.key, patch)}
              onRemove={() => {
                setDays((current) => current.filter((entry) => entry.key !== day.key));
              }}
              onDuplicate={() => {
                setDays((current) => {
                  if (current.length >= MAX_TRAINING_DAYS) return current;
                  const copy = duplicateDay(
                    day,
                    scheduleMode === "FLEXIBLE" ? null : nextFreeWeekday(current),
                  );
                  return [...current, copy];
                });
              }}
              onMove={(direction) => {
                setDays((current) => {
                  const at = current.findIndex((entry) => entry.key === day.key);
                  const target = at + direction;
                  if (at === -1 || target < 0 || target >= current.length) return current;
                  const next = [...current];
                  const moved = next[at] as PlanDayDraft;
                  next[at] = next[target] as PlanDayDraft;
                  next[target] = moved;
                  return next.map((entry) =>
                    entry.key === day.key
                      ? { ...entry, exercises: normaliseSupersetGroups(entry.exercises) }
                      : entry,
                  );
                });
              }}
              exerciseImages={catalogue.data?.images ?? {}}
              exerciseNames={catalogue.data?.names ?? {}}
              onAddExercise={() => setPickerDay(day.key)}
              onPatchExercise={(exerciseKey, patch) => patchExercise(day.key, exerciseKey, patch)}
              onRemoveExercise={(exerciseKey) => {
                setDays((current) =>
                  current.map((entry) =>
                    entry.key === day.key
                      ? {
                          ...entry,
                          exercises: normaliseSupersetGroups(
                            entry.exercises.filter((row) => row.key !== exerciseKey),
                          ),
                        }
                      : entry,
                  ),
                );
              }}
              onDuplicateExercise={(exerciseKey) => {
                setDays((current) =>
                  current.map((entry) =>
                    entry.key === day.key
                      ? {
                          ...entry,
                          exercises: normaliseSupersetGroups(
                            entry.exercises.flatMap((row) =>
                              row.key === exerciseKey ? [row, duplicateExercise(row)] : [row],
                            ),
                          ),
                        }
                      : entry,
                  ),
                );
              }}
              onLinkWithPrevious={(exerciseKey) => linkWithPrevious(day.key, exerciseKey)}
              onUngroup={(exerciseKey) => ungroupExercise(day.key, exerciseKey)}
              onDissolve={(group) => dissolveSuperset(day.key, group)}
              onGroupSuperset={(exerciseKeys) => groupSuperset(day.key, exerciseKeys)}
              onClearSupersets={() => clearDaySupersets(day.key)}
            />
          ))
        )}

        {readOnly ? null : (
          <Button label="افزودن روز" variant="secondary" icon={Plus} onPress={addDay} />
        )}
      </View>

      <BuilderExerciseWizardSheet
        visible={Boolean(pickerDay)}
        onClose={() => setPickerDay(null)}
        onConfirm={(drafts) => {
          if (pickerDay) addExerciseDrafts(pickerDay, drafts);
        }}
      />

      <Sheet
        visible={metaOpen}
        onClose={() => {
          setMetaOpen(false);
          setMetaSheetError(null);
        }}
        title="اطلاعات برنامه"
        footer={
          <Button
            label="ذخیره اطلاعات"
            fullWidth
            onPress={() => {
              const check = validateTemplateMeta(meta);
              if (!check.valid) {
                setMetaSheetError(check.name ?? check.goal ?? check.description ?? "اطلاعات برنامه معتبر نیست.");
                return;
              }
              setMetaSheetError(null);
              setMetaOpen(false);
            }}
          />
        }
      >
        <View testID="plan-meta-sheet" style={{ gap: theme.spacing.sm }}>
          {metaSheetError ? (
            <AppText variant="caption" style={{ color: theme.colors.error }}>
              {metaSheetError}
            </AppText>
          ) : null}
          <Input label="عنوان برنامه" required value={meta.name} onChangeText={(name) => setMeta({ ...meta, name })} />
          <Input
            label="توضیح"
            value={meta.description}
            onChangeText={(description) => setMeta({ ...meta, description })}
            multiline
          />

          <View style={{ gap: 6 }}>
            <AppText variant="caption" weight="semibold" tone="secondary">
              هدف تمرینی
            </AppText>
            <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
              {TRAINING_GOALS.map((goal) => (
                <Button
                  key={goal}
                  label={goalLabel(goal)}
                  size="sm"
                  variant={meta.goal === goal ? "primary" : "secondary"}
                  onPress={() => setMeta({ ...meta, goal })}
                />
              ))}
              <Button
                label="هدف دلخواه"
                size="sm"
                variant={meta.goal === CUSTOM_GOAL ? "primary" : "secondary"}
                onPress={() => setMeta({ ...meta, goal: CUSTOM_GOAL })}
              />
            </View>
            {meta.goal === CUSTOM_GOAL ? (
              <Input
                label="متن هدف"
                value={meta.customGoal}
                onChangeText={(customGoal) => setMeta({ ...meta, customGoal })}
                placeholder="مثلاً آماده‌سازی برای مسابقه"
              />
            ) : null}
          </View>
        </View>
      </Sheet>

      <Sheet
        visible={assignOpen}
        onClose={() => {
          if (!assignBusy) {
            setAssignOpen(false);
            setAssignError(null);
          }
        }}
        title="تخصیص برنامه"
        description={
          exerciseCount > 0
            ? "برای هر ورزشکار یک نسخه جداگانه ساخته می‌شود که تاریخچه و وضعیت خودش را دارد."
            : "برای تخصیص، ابتدا یک روز با حداقل یک حرکت اضافه کنید."
        }
        footer={
          <Button
            label={assignBusy ? "در حال اعمال تخصیص…" : "اعمال تخصیص شاگردان"}
            fullWidth
            loading={assignBusy}
            disabled={exerciseCount === 0 || assignBusy || (diff.added.length === 0 && diff.removed.length === 0)}
            onPress={() => void applyAssignment()}
          />
        }
      >
        <View style={{ gap: 6 }}>
          {assignError ? (
            <AppText variant="caption" style={{ color: theme.colors.error }}>
              {assignError}
            </AppText>
          ) : null}
          {(clients.data ?? []).filter((client) => client.status !== "ARCHIVED").length === 0 ? (
            <AppText variant="caption" tone="muted">
              ورزشکاری در این فضا نیست.
            </AppText>
          ) : (
            (clients.data ?? [])
              .filter((client) => client.status !== "ARCHIVED")
              .map((client) => {
                const checked = assignees.includes(client.id);
                return (
                  <Card
                    key={client.id}
                    padded={false}
                    onPress={() =>
                      setAssignees((current) =>
                        current.includes(client.id)
                          ? current.filter((value) => value !== client.id)
                          : [...current, client.id],
                      )
                    }
                    style={{
                      padding: theme.spacing.md,
                      borderColor: checked ? theme.colors.selected : theme.colors.border,
                      backgroundColor: checked ? theme.colors.primarySubtle : theme.colors.surface,
                    }}
                  >
                    <View style={{ gap: 2 }}>
                      <AppText variant="body" weight="medium">
                        {client.user?.full_name ?? "بدون نام"}
                      </AppText>
                      {client.active_plan ? (
                        <AppText variant="caption" style={{ color: theme.colors.warning }} numberOfLines={1}>
                          برنامه فعال: {client.active_plan.name}
                        </AppText>
                      ) : null}
                    </View>
                  </Card>
                );
              })
          )}
        </View>
      </Sheet>

      <ActivePlanConflictSheet
        visible={activeConflicts.length > 0}
        conflicts={activeConflicts}
        busy={assignBusy}
        onConfirm={() => void applyAssignment(true)}
        onClose={() => setActiveConflicts([])}
      />
    </AppScreen>
  );
}
