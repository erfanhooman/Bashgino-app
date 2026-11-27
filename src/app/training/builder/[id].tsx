import { useMutation, useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowRight, Plus, Save, Users } from "lucide-react-native";
import { startTransition, useEffect, useRef, useState } from "react";
import { BackHandler, View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ErrorState, SkeletonCard } from "@/components/ui/layout";
import { Dialog, Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, EmptyState, MetaChip, SectionHeader } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { ExercisePickerSheet, PlanDayCard } from "@/features/training/PlanDayCard";
import { ScheduleModePicker } from "@/features/training/ScheduleModePicker";
import { claimBuilderTab, resolveBuilderTabIntent } from "@/features/training/builderTab";
import { useClients, usePlanTemplate } from "@/hooks/queries";
import { useExerciseCatalogueSlice } from "@/hooks/useExerciseArtwork";
import { planDraftSignature, usePlanDraftAutosave } from "@/hooks/usePlanDraftAutosave";
import { useRequireRole } from "@/hooks/useRequireRole";
import * as api from "@/services/api/endpoints";
import { qk } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import {
  CUSTOM_GOAL,
  TRAINING_GOALS,
  assignmentDiff,
  buildTemplatePayload,
  createDay,
  createExerciseDraft,
  duplicateDay,
  duplicateExercise,
  emptyTemplateMeta,
  formatJalaliDate,
  goalLabel,
  hasMetaErrors,
  hydrateTemplateDays,
  hydrateTemplateMeta,
  newSupersetGroup,
  templateScheduleMode,
  toPersianDigits,
  validateTemplateMeta,
  validateWorkoutDays,
  type PlanDayDraft,
  type PlanTemplateMetaDraft,
  type ScheduleMode,
} from "@bashgino/domain";
import type { ExerciseLibraryItem } from "@bashgino/domain";

/**
 * Partial-save copy (#65, mirrors the web builder's assignment catch): the
 * content PATCH already committed, so the coach must be told the plan itself is
 * safe and only the assignment needs a retry — never the generic save failure.
 */
function assignmentSaveErrorMessage(error: unknown): string {
  const reason =
    error instanceof Error && error.message.trim() ? error.message.trim() : "دوباره تلاش کنید.";
  return `برنامه ذخیره شد، اما تخصیص شاگردان انجام نشد: ${reason}`;
}

/**
 * Reusable training template editor.
 *
 * Same document contract as the web builder: meta + `days[]`, each day carrying
 * its exercises with the full prescription (sets, reps, timed work, weight, RPE,
 * tempo, rest, coach notes). Saving then reconciles the trainee assignments.
 */
export default function TrainingBuilderScreen() {
  useRequireRole(["COACH", "ORG_ADMIN"]);

  const theme = useTheme();
  const orgId = useOrgId();
  const { id, new: isNewParam, tab } = useLocalSearchParams<{
    id: string;
    new?: string;
    tab?: string | string[];
  }>();
  const templateId = typeof id === "string" ? id : undefined;
  const isNewPlan = isNewParam === "1";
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
  const [pickerDay, setPickerDay] = useState<string | null>(null);
  // One catalogue request for every exercise in the draft, so each row shows the
  // dataset illustration the web builder shows.
  const draftExerciseIds = days.flatMap((day) => day.exercises.map((row) => row.exerciseId));
  const catalogue = useExerciseCatalogueSlice(draftExerciseIds);

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [serverAssignees, setServerAssignees] = useState<string[]>([]);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  // The id whose server document is currently in `days`/`meta`/`scheduleMode`/
  // `assignees`. A state (not a ref) because the draft autosave has to *render*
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
      setDirty(false);
      setHydratedId(template.id);
    });
  }, [query.data, hydratedId]);

  useEffect(() => {
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      if (!dirty) return false;
      setLeaveOpen(true);
      return true;
    });
    return () => subscription.remove();
  }, [dirty]);

  // Card #44 — mirror every confirmed edit into AsyncStorage and offer back a
  // draft the previous session never saved. The master switch is "explicitly
  // editable" (`readOnlySignal === false`), so nothing is read or written until
  // the server has said the coach may edit, and `hydratedId` separately gates
  // every write until the editor actually holds this template's document.
  const autosave = usePlanDraftAutosave({
    templateId: templateId ?? "",
    days,
    meta,
    scheduleMode,
    assignees,
    dirty,
    hydrated: hydratedId !== null && hydratedId === templateId,
    enabled: readOnlySignal === false,
  });
  const { snapshot: draftSnapshot, dismiss: dismissDraft } = autosave;
  const [restoreOpen, setRestoreOpen] = useState(false);
  // One offer per stored draft per screen: dismissing it is session-only, and a
  // later edit must not pop the dialog again.
  const offeredDraftRef = useRef<string | null>(null);

  // Server hydrate → snapshot check → offer only when the draft differs.
  useEffect(() => {
    if (!draftSnapshot || readOnly || hydratedId !== draftSnapshot.templateId) return;
    const offer = `${draftSnapshot.templateId}@${draftSnapshot.savedAt}`;
    if (offeredDraftRef.current === offer) return;
    offeredDraftRef.current = offer;
    if (planDraftSignature(draftSnapshot) === planDraftSignature({ days, meta, scheduleMode, assignees })) {
      // Nothing to recover: the stored draft already matches the server.
      dismissDraft();
      return;
    }
    startTransition(() => setRestoreOpen(true));
  }, [draftSnapshot, dismissDraft, readOnly, hydratedId, days, meta, scheduleMode, assignees]);

  /** Apply the stored draft: pause the mirror, replace the editor state, mark it dirty and resume. The storage entry stays (the next write refreshes it). */
  const applyDraft = () => {
    const draft = autosave.snapshot;
    if (!draft) {
      setRestoreOpen(false);
      return;
    }
    autosave.pause();
    setRestoreOpen(false);
    setDays(draft.days);
    setMeta(draft.meta);
    setScheduleMode(draft.scheduleMode);
    setAssignees(draft.assignees);
    setDirty(true);
    setSaveError(null);
    autosave.resume();
  };

  /** Quiet action next to the dialog copy: throw the stored draft away, keep the editor. */
  const discardDraft = () => {
    autosave.clear();
    setRestoreOpen(false);
  };

  const dismissDraftOffer = () => {
    autosave.dismiss();
    setRestoreOpen(false);
  };

  const touch = () => setDirty(true);

  const patchDay = (dayKey: string, patch: Partial<PlanDayDraft>) => {
    setDays((current) => current.map((day) => (day.key === dayKey ? { ...day, ...patch } : day)));
    touch();
  };

  const addDay = () => {
    setDays((current) => [...current, createDay(current, scheduleMode)]);
    touch();
  };

  const addExercise = (dayKey: string, item: ExerciseLibraryItem) => {
    setDays((current) =>
      current.map((day) =>
        day.key === dayKey ? { ...day, exercises: [...day.exercises, createExerciseDraft(item)] } : day,
      ),
    );
    touch();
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
    touch();
  };

  /** Detach a set of rows from any group, or put them all in `group`. */
  const setExerciseGroup = (dayKey: string, exerciseKeys: string[], group: string | null) => {
    const keys = new Set(exerciseKeys);
    setDays((current) =>
      current.map((day) =>
        day.key === dayKey
          ? {
              ...day,
              exercises: day.exercises.map((exercise) =>
                keys.has(exercise.key) ? { ...exercise, supersetGroup: group } : exercise,
              ),
            }
          : day,
      ),
    );
    touch();
  };

  /** A superset needs two legs — one row is never a group (shared rule). */
  const groupSuperset = (dayKey: string, exerciseKeys: string[]) => {
    if (new Set(exerciseKeys).size < 2) return null;
    const group = newSupersetGroup();
    setExerciseGroup(dayKey, exerciseKeys, group);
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
    touch();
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

  const save = useMutation({
    mutationFn: async () => {
      const metaCheck = validateTemplateMeta(meta);
      if (!metaCheck.valid) throw new Error(metaCheck.name ?? "اطلاعات برنامه معتبر نیست.");
      const dayCheck = validateWorkoutDays(days, { scheduleMode });
      if (!dayCheck.valid) throw new Error("برای ذخیره، پارامترهای نامعتبر روزهای تمرینی را اصلاح کنید.");

      const saved = await api.updatePlanTemplate(orgId as string, templateId as string, {
        ...buildTemplatePayload(meta, days, scheduleMode),
      });

      // Assignment runs only after the content is saved, and only when the plan
      // actually has a day with an exercise — otherwise the server would refuse.
      // A rejected assignment must not masquerade as a failed save: the content
      // PATCH already committed, so the coach is told exactly that (web parity)
      // and stays on the editor with the draft dirty for a retry (#65).
      const canAssign = days.some((day) => day.exercises.length > 0);
      if (canAssign) {
        try {
          await api.setPlanTemplateAssignments(orgId as string, templateId as string, {
            client_profile_ids: assignees,
            sync_content: true,
          });
        } catch (error) {
          setDirty(true);
          throw new Error(assignmentSaveErrorMessage(error));
        }
        setServerAssignees(assignees);
      }
      return saved;
    },
    onSuccess: () => {
      // The server now holds this document, so the recovery entry has served
      // its purpose: drop it before the screen navigates away. A partial save
      // never reaches this branch (the assignment error throws first), which is
      // exactly what keeps the draft alive for the retry.
      autosave.clear();
      setDirty(false);
      void queryClient.invalidateQueries({ queryKey: ["plan-templates", orgId] });
      void queryClient.invalidateQueries({ queryKey: qk.planTemplate(orgId, templateId ?? "") });
      // A completed save-and-assign ends back on the Training menu (#65); a
      // plain content save stays on the editor with a snackbar. Failures never
      // navigate (onError below leaves the error context in place).
      const didAssign = days.some((day) => day.exercises.length > 0) && assignees.length > 0;
      if (isNewPlan || didAssign) {
        router.replace(`/training?saved=${encodeURIComponent(meta.name.trim())}` as never);
        return;
      }
      show("برنامه تمرینی ذخیره شد.", "success");
    },
    onError: (error) => setSaveError(error instanceof Error ? error.message : "ذخیره انجام نشد."),
  });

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
      footer={
        readOnly ? null : (
          <Button
            label={assignees.length > 0 && exerciseCount > 0 ? "ذخیره و تخصیص" : "ذخیره برنامه"}
            size="lg"
            icon={Save}
            fullWidth
            loading={save.isPending}
            onPress={() => {
              // The Button is disabled while loading, but a tap that lands in
              // the same frame can still reach this handler (#65).
              if (save.isPending) return;
              setSaveError(null);
              save.mutate();
            }}
          />
        )
      }
    >
      <Button
        label="بازگشت"
        variant="ghost"
        size="sm"
        icon={ArrowRight}
        onPress={() => (dirty ? setLeaveOpen(true) : router.back())}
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
          {dirty ? <Badge label="ذخیره نشده" tone="warning" /> : null}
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
              onPress={() => setAssignOpen(true)}
            />
          </View>
        )}
      </Card>

      <ScheduleModePicker
        value={scheduleMode}
        onChange={(mode) => {
          setScheduleMode(mode);
          touch();
        }}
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
              canMoveUp={index > 0}
              canMoveDown={index < days.length - 1}
              onPatch={(patch) => patchDay(day.key, patch)}
              onRemove={() => {
                setDays((current) => current.filter((entry) => entry.key !== day.key));
                touch();
              }}
              onDuplicate={() => {
                setDays((current) => [...current, duplicateDay(day)]);
                touch();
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
                  return next;
                });
                touch();
              }}
              exerciseImages={catalogue.data?.images ?? {}}
              exerciseNames={catalogue.data?.names ?? {}}
              onAddExercise={() => setPickerDay(day.key)}
              onPatchExercise={(exerciseKey, patch) => patchExercise(day.key, exerciseKey, patch)}
              onRemoveExercise={(exerciseKey) => {
                setDays((current) =>
                  current.map((entry) =>
                    entry.key === day.key
                      ? { ...entry, exercises: entry.exercises.filter((row) => row.key !== exerciseKey) }
                      : entry,
                  ),
                );
                touch();
              }}
              onDuplicateExercise={(exerciseKey) => {
                setDays((current) =>
                  current.map((entry) =>
                    entry.key === day.key
                      ? {
                          ...entry,
                          exercises: entry.exercises.flatMap((row) =>
                            row.key === exerciseKey ? [row, duplicateExercise(row)] : [row],
                          ),
                        }
                      : entry,
                  ),
                );
                touch();
              }}
              onLinkWithPrevious={(exerciseKey) => linkWithPrevious(day.key, exerciseKey)}
              onUngroup={(exerciseKey) => ungroupExercise(day.key, exerciseKey)}
              onDissolve={(group) => dissolveSuperset(day.key, group)}
            />
          ))
        )}

        {readOnly ? null : (
          <Button label="افزودن روز" variant="secondary" icon={Plus} onPress={addDay} />
        )}
      </View>

      {saveError ? (
        <Card style={{ backgroundColor: theme.colors.errorSubtle, borderColor: theme.colors.errorBorder }}>
          <AppText variant="caption" style={{ color: theme.colors.error }}>
            {saveError}
          </AppText>
        </Card>
      ) : null}

      <ExercisePickerSheet
        visible={Boolean(pickerDay)}
        onClose={() => setPickerDay(null)}
        onSelect={(item) => {
          if (pickerDay) addExercise(pickerDay, item);
        }}
      />

      <Sheet
        visible={metaOpen}
        onClose={() => setMetaOpen(false)}
        title="اطلاعات برنامه"
        footer={
          <Button
            label="ذخیره اطلاعات"
            fullWidth
            onPress={() => {
              const check = validateTemplateMeta(meta);
              if (!check.valid) {
                setSaveError(check.name ?? check.goal ?? "اطلاعات برنامه معتبر نیست.");
                return;
              }
              setMetaOpen(false);
              touch();
            }}
          />
        }
      >
        <View testID="plan-meta-sheet" style={{ gap: theme.spacing.sm }}>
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
        onClose={() => setAssignOpen(false)}
        title="تخصیص برنامه"
        description={
          exerciseCount > 0
            ? "با ذخیره، برای هر ورزشکار یک نسخه جداگانه ساخته می‌شود که تاریخچه و وضعیت خودش را دارد."
            : "برای تخصیص، ابتدا یک روز با حداقل یک حرکت اضافه کنید."
        }
        footer={
          <Button
            label="ثبت تخصیص"
            fullWidth
            disabled={exerciseCount === 0}
            onPress={() => {
              touch();
              setAssignOpen(false);
              show(
                diff.added.length || diff.removed.length
                  ? "تخصیص با ذخیره برنامه اعمال می‌شود."
                  : "تخصیص تغییری ندارد.",
              );
            }}
          />
        }
      >
        <View style={{ gap: 6 }}>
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
                    <AppText variant="body" weight="medium">
                      {client.user?.full_name ?? "بدون نام"}
                    </AppText>
                  </Card>
                );
              })
          )}
        </View>
      </Sheet>

      <Dialog
        visible={restoreOpen && draftSnapshot !== null && !readOnly}
        title="پیش‌نویس ذخیره‌نشده"
        message={
          draftSnapshot
            ? `آخرین ویرایش ذخیره‌نشدهٔ این برنامه در ${formatJalaliDate(draftSnapshot.savedAt, {
                showTime: true,
              })} ثبت شده است. با بازیابی، روزها، اطلاعات برنامه و تخصیص‌ها به همان نسخه برمی‌گردند.`
            : undefined
        }
        confirmLabel="بازیابی پیش‌نویس"
        cancelLabel="نادیده گرفتن"
        onCancel={dismissDraftOffer}
        onConfirm={applyDraft}
      >
        <Button
          label="حذف پیش‌نویس"
          variant="ghost"
          size="sm"
          onPress={discardDraft}
          style={{ alignSelf: "flex-start" }}
        />
      </Dialog>

      <Dialog
        visible={leaveOpen}
        title="تغییرات ذخیره نشده"
        message="اگر خارج شوید، تغییرات ذخیره‌نشده از بین می‌رود."
        confirmLabel="خروج بدون ذخیره"
        cancelLabel="بمان"
        destructive
        onCancel={() => setLeaveOpen(false)}
        onConfirm={() => {
          setLeaveOpen(false);
          setDirty(false);
          router.back();
        }}
      />
    </AppScreen>
  );
}
