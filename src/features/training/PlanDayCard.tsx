import { useQuery } from "@tanstack/react-query";
import { Image } from "expo-image";
import { Check, ChevronDown, ChevronUp, Copy, Dumbbell, Info, Link2, Plus, Search, Trash2, Unlink, X, Zap } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, TextInput, View } from "react-native";

import {
  WEEK_DAY_LABELS,
  applySetCount,
  parseRepsList,
  resolveDurationPerSet,
  resolveRepsPerSet,
  setDurationAt,
  setRepAt,
  toAsciiDigits,
  weekdayLabel,
  type ExerciseLibraryItem,
  type PlanDayDraft,
  type PlanExerciseDraft,
  type ScheduleMode,
  supersetGroupsOf,
  supersetLetter,
  supersetPosition,
  toPersianDigits,
} from "@bashgino/domain";
import type { ExerciseListItem, MuscleGroup } from "@bashgino/types";

import { Button, IconButton } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Sheet } from "@/components/ui/overlay";
import { Badge, Card, MetaChip } from "@/components/ui/surface";
import { AppText, ltrIsolate } from "@/components/ui/text";
import { resolveMediaUrl } from "@/services/api/media";
import * as api from "@/services/api/endpoints";
import { useTheme } from "@/theme";

import PerSetNumberInput from "./PerSetNumberInput";

/**
 * One training day inside the plan editor.
 *
 * Collapsed by default; the header is a summary a coach can scan (day name,
 * weekday, exercise count, estimated minutes). Expanding reveals the day name,
 * weekday picker and the exercise rows with their full prescription.
 */
export function PlanDayCard({
  day,
  index,
  readOnly,
  scheduleMode = "WEEKLY",
  canMoveUp,
  canMoveDown,
  onPatch,
  onRemove,
  onDuplicate,
  onMove,
  onAddExercise,
  onPatchExercise,
  onRemoveExercise,
  onDuplicateExercise,
  onLinkWithPrevious,
  onUngroup,
  onDissolve,
  onGroupSuperset,
  onClearSupersets,
  exerciseImages,
  exerciseNames,
}: {
  day: PlanDayDraft;
  index: number;
  readOnly?: boolean;
  /** Card #168: FLEXIBLE hides every weekday control; WEEKLY requires one. */
  scheduleMode?: ScheduleMode;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onPatch: (patch: Partial<PlanDayDraft>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  onMove: (direction: -1 | 1) => void;
  onAddExercise: () => void;
  onPatchExercise: (exerciseKey: string, patch: Partial<PlanExerciseDraft>) => void;
  onRemoveExercise: (exerciseKey: string) => void;
  onDuplicateExercise: (exerciseKey: string) => void;
  /** Link a row to the one above it as a superset (card #42). */
  onLinkWithPrevious?: (exerciseKey: string) => void;
  /** Detach one row from its superset. */
  onUngroup?: (exerciseKey: string) => void;
  /** Detach every row in a group. */
  onDissolve?: (group: string) => void;
  /** Card #168 multi-select grouping: selected keys become one superset block. */
  onGroupSuperset?: (exerciseKeys: string[]) => void;
  /** Dissolve every superset in the day («حذف سوپرست»). */
  onClearSupersets?: () => void;
  /** exerciseId → artwork URL, from the shared catalogue query. */
  exerciseImages?: Record<string, string>;
  /** exerciseId → localized name; plan payloads only carry the UUID. */
  exerciseNames?: Record<string, string>;
}) {
  const theme = useTheme();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const togglePicked = (key: string) =>
    setPicked((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  const finishGrouping = () => {
    if (picked.length < 2 || !onGroupSuperset) return;
    onGroupSuperset(picked);
    setPicked([]);
    setSelecting(false);
  };

  // Superset chrome is per-day and follows first-appearance order. A group
  // that shrank to one row is solo again: the API keeps the opaque id, but the
  // coach must not see a "superset of one" (shared singleton rule with web).
  const groupCounts = new Map<string, number>();
  for (const exercise of day.exercises) {
    if (exercise.supersetGroup) {
      groupCounts.set(exercise.supersetGroup, (groupCounts.get(exercise.supersetGroup) ?? 0) + 1);
    }
  }
  const activeGroups = supersetGroupsOf(day).filter((group) => (groupCounts.get(group) ?? 0) >= 2);
  const supersetLabelFor = (group: string | null): string | null => {
    if (!group || !activeGroups.includes(group)) return null;
    return `سوپرست ${toPersianDigits(activeGroups.indexOf(group) + 1)}`;
  };

  return (
    <Card style={{ gap: theme.spacing.sm }}>
      {/* Collapse lives on the chevron only (card #156): the header title is the
          name field, so typing/tapping it must never toggle the card. */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1, gap: 2 }}>
          <TextInput
            value={day.name}
            onChangeText={(name) => onPatch({ name })}
            editable={!readOnly}
            maxLength={128}
            placeholder={`روز ${toPersianDigits(index + 1)}`}
            placeholderTextColor={theme.colors.textMuted}
            accessibilityLabel={`نام روز تمرینی ${toPersianDigits(index + 1)}`}
            style={{
              fontFamily: theme.fontFamily.bold,
              fontSize: 14,
              lineHeight: 20,
              color: theme.colors.text,
              textAlign: "right",
              writingDirection: "rtl",
              paddingVertical: 2,
              paddingHorizontal: 0,
              borderBottomWidth: 1,
              borderBottomColor: "transparent",
            }}
          />
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {(scheduleMode === "FLEXIBLE"
              ? [`${toPersianDigits(day.exercises.length)} حرکت`]
              : [weekdayLabel(day.weekday), `${toPersianDigits(day.exercises.length)} حرکت`]
            ).join(" · ")}
          </AppText>
        </View>
        {readOnly ? null : (
          <IconButton
            icon={day.collapsed ? ChevronDown : ChevronUp}
            label={`${day.name.trim() || `روز ${toPersianDigits(index + 1)}`} — ${
              day.collapsed ? "باز کردن" : "بستن"
            }`}
            accessibilityState={{ expanded: !day.collapsed }}
            onPress={() => onPatch({ collapsed: !day.collapsed })}
          />
        )}
      </View>

      {day.collapsed ? null : (
        <View style={{ gap: theme.spacing.sm }}>
          {scheduleMode === "WEEKLY" ? (
            <View style={{ gap: 6 }}>
              <AppText variant="caption" weight="semibold" tone="secondary">
                روز هفته
              </AppText>
              <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
                {WEEK_DAY_LABELS.map((label, weekday) => {
                  const active = day.weekday === weekday;
                  return (
                    <Button
                      key={label}
                      label={label}
                      size="sm"
                      variant={active ? "primary" : "secondary"}
                      disabled={readOnly}
                      onPress={() => onPatch({ weekday })}
                    />
                  );
                })}
              </View>
            </View>
          ) : null}

          <View style={{ gap: theme.spacing.sm }}>
            {!readOnly && day.exercises.length >= 2 ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                  flexWrap: "wrap",
                  borderWidth: 1,
                  borderColor: theme.colors.border,
                  borderRadius: theme.radius.md,
                  backgroundColor: theme.colors.surfaceSubtle,
                  paddingHorizontal: 10,
                  paddingVertical: 8,
                }}
              >
                {selecting ? (
                  <>
                    <AppText variant="caption" weight="semibold" tone="secondary">
                      {picked.length > 0
                        ? `${toPersianDigits(picked.length)} حرکت انتخاب شد`
                        : "حرکت‌ها را انتخاب کنید"}
                    </AppText>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      <Button
                        label={`اتصال (${toPersianDigits(picked.length)})`}
                        size="sm"
                        icon={Link2}
                        disabled={picked.length < 2}
                        onPress={finishGrouping}
                      />
                      <Button
                        label="لغو"
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          setSelecting(false);
                          setPicked([]);
                        }}
                      />
                    </View>
                  </>
                ) : (
                  <>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
                      <Zap size={14} color={theme.colors.brandInk} strokeWidth={2.2} />
                      <AppText variant="caption" weight="bold" style={{ color: theme.colors.brandInk }}>
                        سوپرست
                      </AppText>
                    </View>
                    <View style={{ flexDirection: "row", gap: 6 }}>
                      {activeGroups.length > 0 && onClearSupersets ? (
                        <Button
                          label="حذف سوپرست"
                          size="sm"
                          variant="ghost"
                          onPress={onClearSupersets}
                        />
                      ) : null}
                      <Button
                        label="تنظیم سوپرست"
                        size="sm"
                        variant="secondary"
                        onPress={() => {
                          setSelecting(true);
                          setPicked([]);
                        }}
                      />
                    </View>
                  </>
                )}
              </View>
            ) : null}

            {day.exercises.length === 0 ? (
              <AppText variant="caption" tone="muted">
                برای این روز حرکتی اضافه نشده است.
              </AppText>
            ) : (
              day.exercises.map((exercise, exerciseIndex) => {
                const group = supersetLabelFor(exercise.supersetGroup) ? exercise.supersetGroup : null;
                const firstOfGroup =
                  group !== null &&
                  day.exercises.findIndex((row) => row.supersetGroup === group) === exerciseIndex;
                return (
                  <ExerciseRow
                    key={exercise.key}
                    exercise={exercise}
                    index={exerciseIndex}
                    readOnly={readOnly}
                    supersetLabel={supersetLabelFor(group)}
                    supersetLetter={
                      group ? supersetLetter(supersetPosition(day, group, exercise.key)) || null : null
                    }
                    canLinkWithPrevious={exerciseIndex > 0}
                    onLinkWithPrevious={
                      onLinkWithPrevious ? () => onLinkWithPrevious(exercise.key) : undefined
                    }
                    onUngroup={onUngroup ? () => onUngroup(exercise.key) : undefined}
                    onDissolve={
                      firstOfGroup && group && onDissolve ? () => onDissolve(group) : undefined
                    }
                    selectMode={selecting}
                    selected={picked.includes(exercise.key)}
                    onToggleSelect={() => togglePicked(exercise.key)}
                    onPatch={(patch) => onPatchExercise(exercise.key, patch)}
                    onRemove={() => onRemoveExercise(exercise.key)}
                    onDuplicate={() => onDuplicateExercise(exercise.key)}
                    thumbnailUrl={exerciseImages?.[exercise.exerciseId]}
                    displayName={exerciseNames?.[exercise.exerciseId]}
                  />
                );
              })
            )}

            {readOnly ? null : (
              <Button
                label="افزودن حرکت"
                variant="secondary"
                size="sm"
                icon={Plus}
                onPress={onAddExercise}
              />
            )}
          </View>

          {readOnly ? null : (
            <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
              <Button label="بالا" variant="ghost" size="sm" disabled={!canMoveUp} onPress={() => onMove(-1)} />
              <Button label="پایین" variant="ghost" size="sm" disabled={!canMoveDown} onPress={() => onMove(1)} />
              <Button label="تکرار روز" variant="ghost" size="sm" icon={Copy} onPress={onDuplicate} />
              <Button label="حذف روز" variant="ghost" size="sm" icon={Trash2} onPress={onRemove} />
            </View>
          )}
        </View>
      )}
    </Card>
  );
}

export function PerSetTargetFields({
  exercise,
  readOnly,
  onPatch,
}: {
  exercise: PlanExerciseDraft;
  readOnly?: boolean;
  onPatch: (patch: Partial<PlanExerciseDraft>) => void;
}) {
  const timed = exercise.durationSeconds !== null;
  const count = Math.max(1, Math.min(Number(exercise.sets) || 1, 50));
  const values = timed
    ? resolveDurationPerSet(exercise.durationSeconds ?? 30, exercise.durationList, count)
    : resolveRepsPerSet(exercise.reps, exercise.repsList, count);
  return (
    <View style={{ gap: 6 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <AppText variant="caption" weight="semibold" tone="secondary">
          {timed ? "ثانیه" : "تکرار"} ({toPersianDigits(count)} ست)
        </AppText>
        {!readOnly ? (
          <View style={{ flexDirection: "row", gap: 4 }}>
            <Button
              label="تکرار"
              size="sm"
              variant={!timed ? "primary" : "secondary"}
              onPress={() => {
                if (timed) onPatch({ durationSeconds: null });
              }}
            />
            <Button
              label="زمانی"
              size="sm"
              variant={timed ? "primary" : "secondary"}
              onPress={() => {
                if (!timed) {
                  onPatch({
                    durationSeconds: exercise.durationSeconds ?? 30,
                    durationList: exercise.durationList ?? Array(count).fill(30),
                  });
                }
              }}
            />
          </View>
        ) : null}
      </View>
      {values.length > 1 && values.some((value) => value !== values[0]) ? (
        <AppText variant="overline" tone="brand">
          {ltrIsolate(values.map((value) => toPersianDigits(value)).join(" · "))}
        </AppText>
      ) : null}
      {(() => {
        const fields = values.map((value, index) => (
          <PerSetNumberInput
            key={index}
            label={`ست ${toPersianDigits(index + 1)}`}
            accessibilityLabel={`${timed ? "زمان" : "تکرار"} ست ${toPersianDigits(index + 1)}`}
            value={value}
            editable={!readOnly}
            onCommit={(parsed) => {
              if (timed) {
                const next = setDurationAt(exercise, index, parsed);
                onPatch({ durationList: next.durationList, durationSeconds: next.durationSeconds });
              } else {
                const next = setRepAt(exercise, index, parsed);
                onPatch({ repsList: next.repsList });
              }
            }}
          />
        ));
        if (count <= 6) {
          return (
            <View style={{ flexDirection: "row", gap: 6 }}>
              {values.map((_, index) => (
                <View key={index} style={{ flex: 1, minWidth: 0 }}>
                  {fields[index]}
                </View>
              ))}
            </View>
          );
        }
        return (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {values.map((_, index) => (
              <View key={index} style={{ width: 52 }}>
                {fields[index]}
              </View>
            ))}
          </ScrollView>
        );
      })()}
    </View>
  );
}

function ExerciseRow({
  exercise,
  index,
  readOnly,
  supersetLabel,
  supersetLetter,
  canLinkWithPrevious,
  onLinkWithPrevious,
  onUngroup,
  onDissolve,
  selectMode = false,
  selected = false,
  onToggleSelect,
  onPatch,
  onRemove,
  onDuplicate,
  thumbnailUrl,
  displayName,
}: {
  exercise: PlanExerciseDraft;
  index: number;
  readOnly?: boolean;
  /** «سوپرست ۱» when the row is in a real group; null = solo. */
  supersetLabel: string | null;
  /** A/B/C position inside the group; null = solo. */
  supersetLetter: string | null;
  canLinkWithPrevious: boolean;
  onLinkWithPrevious?: () => void;
  onUngroup?: () => void;
  onDissolve?: () => void;
  selectMode?: boolean;
  selected?: boolean;
  onToggleSelect?: () => void;
  onPatch: (patch: Partial<PlanExerciseDraft>) => void;
  onRemove: () => void;
  onDuplicate: () => void;
  thumbnailUrl?: string;
  displayName?: string;
}) {
  const theme = useTheme();
  const [expanded, setExpanded] = useState(false);
  return (
    <View
      style={{
        borderWidth: 1,
        // Logical start edge: in this RTL app that is the right side, the same
        // edge the web marks with `border-s-primary`.
        borderStartWidth: supersetLabel ? 3 : 1,
        borderStartColor: supersetLabel ? theme.colors.primary : theme.colors.border,
        borderColor: theme.colors.border,
        borderRadius: theme.radius.md,
        padding: theme.spacing.sm,
        gap: theme.spacing.sm,
        backgroundColor: theme.colors.surfaceSubtle,
      }}
    >
      {/* RTL app: `row` lays the first child (artwork) on the right, mirroring
          the web day rows. `row-reverse` would push the artwork left. */}
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        {selectMode ? (
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: selected }}
            accessibilityLabel={`انتخاب ${exercise.name} برای سوپرست`}
            onPress={onToggleSelect}
            style={{
              width: 28,
              height: 28,
              borderRadius: 8,
              borderWidth: 1,
              alignItems: "center",
              justifyContent: "center",
              borderColor: selected ? theme.colors.primary : theme.colors.borderStrong,
              backgroundColor: selected ? theme.colors.primary : theme.colors.surface,
            }}
          >
            {selected ? <Check size={16} color={theme.colors.onPrimary} strokeWidth={2.5} /> : null}
          </Pressable>
        ) : null}
        <ExerciseThumb url={thumbnailUrl} size={40} />
        <View style={{ flex: 1, gap: 2 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
            <AppText variant="body" weight="medium" numberOfLines={1} style={{ flexShrink: 1 }}>
              {displayName || exercise.name || exercise.canonicalName}
            </AppText>
            {supersetLabel ? (
              <Badge
                label={supersetLetter ? `${supersetLabel} · ${supersetLetter}` : supersetLabel}
                tone="primary"
                icon={<Link2 size={10} color={theme.colors.brandInk} strokeWidth={2.2} />}
              />
            ) : null}
          </View>
          <AppText variant="caption" tone="muted" numberOfLines={1}>
            {`${toPersianDigits(exercise.sets)} ست · ${
              exercise.durationSeconds !== null && exercise.durationList && exercise.durationList.length > 0
                ? `${resolveDurationPerSet(exercise.durationSeconds, exercise.durationList, exercise.sets).map((v) => toPersianDigits(v)).join(" · ")} ثانیه`
                : exercise.durationSeconds !== null
                  ? `${toPersianDigits(exercise.durationSeconds)} ثانیه`
                  : exercise.repsList && exercise.repsList.length > 0
                    ? `${resolveRepsPerSet(exercise.reps, exercise.repsList, exercise.sets).map((v) => toPersianDigits(v)).join(" · ")} تکرار`
                    : `${toPersianDigits(exercise.reps || "—")} تکرار`
            } · استراحت ${toPersianDigits(
              Math.round(exercise.restSeconds / 60) || 0,
            )} دقیقه`}
          </AppText>
        </View>
        <IconButton
          icon={expanded ? ChevronUp : ChevronDown}
          label={expanded ? "بستن حرکت" : "جزئیات حرکت"}
          onPress={() => setExpanded((current) => !current)}
        />
      </View>

      {expanded ? (
        <View style={{ gap: theme.spacing.sm }}>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Input
                label="ست"
                value={String(exercise.sets)}
                onChangeText={(value) => {
                  const next = applySetCount(
                    exercise,
                    Number(toAsciiDigits(value).replace(/\D/g, "")) || 0,
                  );
                  onPatch({ sets: next.sets, repsList: next.repsList, durationList: next.durationList });
                }}
                keyboardType="number-pad"
                numeric
                editable={!readOnly}
              />
            </View>
          </View>
          <PerSetTargetFields exercise={exercise} readOnly={readOnly} onPatch={onPatch} />

          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Input
                label="استراحت (ثانیه)"
                value={String(exercise.restSeconds)}
                onChangeText={(value) => onPatch({ restSeconds: Number(toAsciiDigits(value).replace(/\D/g, "")) || 0 })}
                keyboardType="number-pad"
                numeric
                editable={!readOnly}
              />
            </View>
          </View>

          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Input
                label="وزن پیشنهادی (کیلو)"
                value={exercise.weightKg === null ? "" : String(exercise.weightKg)}
                onChangeText={(value) => {
                  const cleaned = toAsciiDigits(value).replace(/[^\d.]/g, "");
                  onPatch({ weightKg: cleaned ? Number(cleaned) : null });
                }}
                keyboardType="decimal-pad"
                numeric
                editable={!readOnly}
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label="RPE"
                value={exercise.rpe === null ? "" : String(exercise.rpe)}
                onChangeText={(value) => {
                  const cleaned = toAsciiDigits(value).replace(/[^\d.]/g, "");
                  onPatch({ rpe: cleaned ? Number(cleaned) : null });
                }}
                keyboardType="decimal-pad"
                numeric
                placeholder="۶ تا ۱۰"
                editable={!readOnly}
              />
            </View>
          </View>

          <Input
            label="تمپو"
            value={exercise.tempo}
            onChangeText={(tempo) => onPatch({ tempo })}
            placeholder="مثلاً ۳-۱-۲"
            numeric
            editable={!readOnly}
          />
          <Input
            label="یادداشت برای ورزشکار"
            value={exercise.instructions}
            onChangeText={(instructions) => onPatch({ instructions })}
            multiline
            editable={!readOnly}
          />
        </View>
      ) : null}

      {readOnly ? null : (
        <View style={{ flexDirection: "row", gap: theme.spacing.sm, flexWrap: "wrap" }}>
          <MetaChip label={`حرکت ${toPersianDigits(index + 1)}`} />
          {supersetLabel ? (
            onUngroup ? (
              <Button
                label="جدا کردن از سوپرست"
                variant="ghost"
                size="sm"
                icon={Unlink}
                onPress={onUngroup}
              />
            ) : null
          ) : onLinkWithPrevious ? (
            <Button
              label="اتصال به حرکت قبلی"
              variant="ghost"
              size="sm"
              icon={Link2}
              disabled={!canLinkWithPrevious}
              onPress={onLinkWithPrevious}
            />
          ) : null}
          {onDissolve ? (
            <Button
              label="حذف سوپرست"
              variant="ghost"
              size="sm"
              icon={Unlink}
              onPress={onDissolve}
            />
          ) : null}
          <Button label="تکرار حرکت" variant="ghost" size="sm" icon={Copy} onPress={onDuplicate} />
          <Button label="حذف حرکت" variant="ghost" size="sm" icon={Trash2} onPress={onRemove} />
        </View>
      )}
    </View>
  );
}

/**
 * Exercise picker.
 *
 * One debounced catalogue query; tapping a row hands the caller the full library
 * item so the draft keeps its canonical name and muscle labels without a second
 * request.
 *
 * Muscle filtering is two-level (card #53): the chips are the server's parent
 * groups and send `parent_muscle_group`, which expands to every muscle in the
 * group. Picking one of that group's muscles narrows to a single `muscle`; the
 * two parameters are never sent together.
 */

/**
 * Offline fallback for the group chips, mirroring the backend taxonomy
 * (`apps/exercises/taxonomy.py`). Online, `GET /muscles/groups/` overrides
 * these labels, counts and order — the fallback only keeps a cold/offline picker
 * usable instead of leaving a coach without filters.
 */
const FALLBACK_MUSCLE_GROUPS: readonly Pick<MuscleGroup, "key" | "label_fa" | "label_en">[] = [
  { key: "chest", label_fa: "سینه", label_en: "Chest" },
  { key: "back", label_fa: "پشت و زیربغل", label_en: "Back" },
  { key: "shoulders", label_fa: "شانه", label_en: "Shoulders" },
  { key: "arms", label_fa: "بازو و ساعد", label_en: "Arms" },
  { key: "core", label_fa: "مرکز بدن", label_en: "Core" },
  { key: "legs", label_fa: "پا", label_en: "Legs" },
  { key: "full_body", label_fa: "کل بدن", label_en: "Full body" },
];

/**
 * Parent group → the `Muscle.body_part` values the backend groups together.
 *
 * The groups endpoint exposes labels and counts but not membership, and leaf
 * suggestions need the mapping before any exercise result exists. It is the
 * same constant the offline fallback mirrors; a taxonomy change updates one
 * place here and the parent query itself still resolves entirely server-side.
 */
const MUSCLE_GROUP_BODY_PARTS: Record<string, string[]> = {
  chest: ["سینه"],
  back: ["پشت"],
  shoulders: ["سرشانه"],
  arms: ["بازو", "ساعد"],
  core: ["مرکز بدن"],
  legs: ["ران و باسن", "ساق و پا"],
  full_body: ["کل بدن"],
};

interface MuscleGroupOption {
  key: string;
  label_fa: string;
  label_en: string;
  /** Absent on the offline fallback, where showing a fake 0 would be a lie. */
  exercise_count?: number;
  bodyParts: string[];
}

const EQUIPMENT_OPTIONS = [
  { key: "", label: "همه تجهیزات" },
  { key: "barbell", label: "هالتر" },
  { key: "dumbbell", label: "دمبل" },
  { key: "cable", label: "سیم‌کش" },
  { key: "machine", label: "دستگاه" },
  { key: "bodyweight", label: "وزن بدن" },
];

interface ExercisePickerSheetProps {
  visible: boolean;
  onClose: () => void;
  onSelect: (item: ExerciseLibraryItem) => void;
}

/**
 * The picker is keyed by visibility on purpose: closing and reopening remounts
 * the stateful body, which is the reset-on-open rule without a setState effect
 * cascading renders. A search or parent group from the previous movement must
 * not leak into the next open.
 */
export function ExercisePickerSheet(props: ExercisePickerSheetProps) {
  return <ExercisePickerSheetBody key={props.visible ? "open" : "closed"} {...props} />;
}

function ExercisePickerSheetBody({ visible, onClose, onSelect }: ExercisePickerSheetProps) {
  const theme = useTheme();
  const [search, setSearch] = useState("");
  const [parentGroup, setParentGroup] = useState("");
  const [leafMuscle, setLeafMuscle] = useState("");
  const [equipment, setEquipment] = useState("");
  const [detailItem, setDetailItem] = useState<ExerciseListItem | null>(null);

  const groupsQuery = useQuery({
    queryKey: ["muscle-groups"],
    queryFn: api.getMuscleGroups,
    enabled: visible,
    staleTime: 60 * 60_000,
    // A dead network must fall through to the constants promptly; the default
    // `online` mode pauses the request and leaves the chips absent.
    networkMode: "always",
  });

  const groups = useMemo<MuscleGroupOption[]>(() => {
    const rows: readonly (Pick<MuscleGroup, "key" | "label_fa" | "label_en"> & {
      exercise_count?: number;
    })[] = groupsQuery.data?.length ? groupsQuery.data : FALLBACK_MUSCLE_GROUPS;
    // Server order and labels win; the body-part map only scopes leaf chips.
    return rows.map((group) => ({
      ...group,
      bodyParts: MUSCLE_GROUP_BODY_PARTS[group.key] ?? [],
    }));
  }, [groupsQuery.data]);

  const selectedGroup = groups.find((group) => group.key === parentGroup);

  const musclesQuery = useQuery({
    queryKey: ["muscles"],
    queryFn: api.getMuscles,
    enabled: visible && Boolean(parentGroup),
    staleTime: 60 * 60_000,
    networkMode: "always",
  });

  // Leaves are the selected group's own muscles. `muscle` matches the
  // canonical name, so the chip carries the canonical name as its value and the
  // Persian translation as its face.
  const leafMuscles = useMemo(() => {
    if (!selectedGroup || selectedGroup.bodyParts.length === 0) return [];
    return (musclesQuery.data ?? []).filter(
      (muscle) => muscle.body_part && selectedGroup.bodyParts.includes(muscle.body_part),
    );
  }, [musclesQuery.data, selectedGroup]);

  const query = useQuery({
    queryKey: ["exercise-picker", search, parentGroup, leafMuscle, equipment],
    queryFn: () =>
      api.getExercises({
        q: search || undefined,
        // Exactly one muscle scope: a leaf replaces the parent filter, while the
        // parent chip stays on screen as the scope it was narrowed from.
        parentMuscleGroup: parentGroup && !leafMuscle ? parentGroup : undefined,
        muscle: leafMuscle || undefined,
        equipment: equipment || undefined,
        pageSize: 30,
      }),
    enabled: visible,
    staleTime: 5 * 60_000,
    // Offline should surface an error state, not spin forever on a paused query.
    networkMode: "always",
  });

  const rows = useMemo<ExerciseListItem[]>(() => {
    const payload = query.data;
    if (!payload) return [];
    return Array.isArray(payload) ? payload : payload.results;
  }, [query.data]);

  /** Tap a parent chip: select, widen from a leaf, then clear on the third tap. */
  const pressGroup = (key: string) => {
    if (parentGroup !== key) {
      setParentGroup(key);
      setLeafMuscle("");
      return;
    }
    if (leafMuscle) {
      setLeafMuscle("");
      return;
    }
    setParentGroup("");
  };

  const clearMuscleFilter = () => {
    setParentGroup("");
    setLeafMuscle("");
  };

  return (
    <>
      <Sheet visible={visible} onClose={onClose} title="افزودن حرکت" description="جست‌وجو و فیلتر کتابخانه حرکات">
        <View style={{ gap: theme.spacing.sm }}>
          <Input
            placeholder="نام حرکت"
            value={search}
            onChangeText={setSearch}
            leading={<Search size={17} color={theme.colors.textMuted} strokeWidth={2} />}
            autoCorrect={false}
          />

          {/* Parent muscle-group chips — server taxonomy, one tap wide */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 6, paddingVertical: 2, alignItems: "center" }}
          >
            <Pressable
              key="all"
              testID="muscle-group-chip-all"
              accessibilityRole="button"
              accessibilityState={{ selected: parentGroup === "" }}
              onPress={clearMuscleFilter}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: theme.radius.sm,
                backgroundColor: parentGroup === "" ? theme.colors.primarySubtle : theme.colors.surfaceSubtle,
                borderWidth: 1,
                borderColor: parentGroup === "" ? theme.colors.brandInk : theme.colors.border,
              }}
            >
              <AppText
                variant="caption"
                weight={parentGroup === "" ? "bold" : "medium"}
                tone={parentGroup === "" ? "brand" : "secondary"}
              >
                همه عضلات
              </AppText>
            </Pressable>
            {groups.map((group) => {
              const active = parentGroup === group.key;
              // Count zero is data, not absence: `full_body` ships 0 and must
              // still render (the server decides the label and the number).
              const label =
                typeof group.exercise_count === "number"
                  ? `${group.label_fa} ${toPersianDigits(group.exercise_count)}`
                  : group.label_fa;
              return (
                <Pressable
                  key={group.key}
                  testID={`muscle-group-chip-${group.key}`}
                  accessibilityRole="button"
                  accessibilityLabel={group.label_fa}
                  accessibilityState={{ selected: active }}
                  onPress={() => pressGroup(group.key)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 5,
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: theme.radius.sm,
                    backgroundColor: active ? theme.colors.primarySubtle : theme.colors.surfaceSubtle,
                    borderWidth: 1,
                    borderColor: active ? theme.colors.brandInk : theme.colors.border,
                  }}
                >
                  <AppText variant="caption" weight={active ? "bold" : "medium"} tone={active ? "brand" : "secondary"}>
                    {label}
                  </AppText>
                  {active ? (
                    <Pressable
                      testID={`muscle-group-clear-${group.key}`}
                      accessibilityRole="button"
                      accessibilityLabel={`پاک کردن فیلتر ${group.label_fa}`}
                      onPress={(event) => {
                        event.stopPropagation();
                        clearMuscleFilter();
                      }}
                      hitSlop={8}
                    >
                      <X size={12} color={theme.colors.brandInk} strokeWidth={2.5} />
                    </Pressable>
                  ) : null}
                </Pressable>
              );
            })}
          </ScrollView>

          {/* Leaves of the selected group — narrow from the parent to one muscle */}
          {selectedGroup && leafMuscles.length > 0 ? (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              testID="muscle-leaf-row"
              contentContainerStyle={{ gap: 6, paddingVertical: 2, alignItems: "center" }}
            >
              <AppText variant="caption" tone="muted">
                محدود کردن به
              </AppText>
              {leafMuscles.map((leaf) => {
                const active = leafMuscle === leaf.canonical_name;
                return (
                  <Pressable
                    key={leaf.id}
                    testID={`muscle-leaf-chip-${leaf.id}`}
                    accessibilityRole="button"
                    accessibilityLabel={leaf.localized_name_fa || leaf.canonical_name}
                    accessibilityState={{ selected: active }}
                    onPress={() => setLeafMuscle(active ? "" : leaf.canonical_name)}
                    style={{
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: theme.radius.sm,
                      backgroundColor: active ? theme.colors.primarySubtle : theme.colors.surfaceSubtle,
                      borderWidth: 1,
                      borderColor: active ? theme.colors.brandInk : theme.colors.border,
                    }}
                  >
                    <AppText variant="caption" weight={active ? "bold" : "medium"} tone={active ? "brand" : "secondary"}>
                      {leaf.localized_name_fa || leaf.canonical_name}
                    </AppText>
                  </Pressable>
                );
              })}
            </ScrollView>
          ) : null}

          {/* Equipment Filter Chips */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingVertical: 2 }}>
            {EQUIPMENT_OPTIONS.map((opt) => {
              const active = equipment === opt.key;
              return (
                <Pressable
                  key={opt.key}
                  onPress={() => setEquipment(opt.key)}
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 5,
                    borderRadius: theme.radius.sm,
                    backgroundColor: active ? theme.colors.primarySubtle : theme.colors.surfaceSubtle,
                    borderWidth: 1,
                    borderColor: active ? theme.colors.brandInk : theme.colors.border,
                  }}
                >
                  <AppText variant="caption" weight={active ? "bold" : "medium"} tone={active ? "brand" : "secondary"}>
                    {opt.label}
                  </AppText>
                </Pressable>
              );
            })}
          </ScrollView>

          {query.isLoading ? (
            <AppText variant="caption" tone="muted">
              در حال جست‌وجو…
            </AppText>
          ) : query.isError && rows.length === 0 ? (
            <AppText testID="exercise-picker-error" variant="caption" tone="muted">
              دریافت کتابخانه حرکات ممکن نشد. اتصال اینترنت را بررسی کنید.
            </AppText>
          ) : rows.length === 0 ? (
            <AppText testID="exercise-picker-empty" variant="caption" tone="muted">
              حرکتی با این مشخصات پیدا نشد.
            </AppText>
          ) : (
            rows.slice(0, 30).map((item) => (
              <Card
                key={item.id}
                padded={false}
                onPress={() => {
                  onSelect(toLibraryItem(item));
                  setSearch("");
                  onClose();
                }}
                style={{ padding: theme.spacing.sm, gap: 8, flexDirection: "row", alignItems: "center" }}
              >
                <ExerciseThumb url={resolveMediaUrl(item.thumbnail_url)} size={48} />
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText variant="body" weight="medium" numberOfLines={1}>
                    {item.localized_name || item.canonical_name}
                  </AppText>
                  <AppText variant="caption" tone="muted" numberOfLines={1}>
                    {[
                      item.primary_muscles?.[0]?.localized_name_fa ??
                        item.primary_muscles?.[0]?.canonical_name ??
                        null,
                      item.equipment?.[0]?.localized_name_fa ?? item.equipment?.[0]?.canonical_name ?? null,
                    ]
                      .filter(Boolean)
                      .join(" · ") ||
                      item.category ||
                      "—"}
                  </AppText>
                </View>

                {/* Detail info trigger */}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="اطلاعات حرکت"
                  onPress={(e) => {
                    e.stopPropagation();
                    setDetailItem(item);
                  }}
                  hitSlop={8}
                  style={{ padding: 6 }}
                >
                  <Info size={18} color={theme.colors.brandInk} strokeWidth={2} />
                </Pressable>
              </Card>
            ))
          )}
        </View>
      </Sheet>

      {/* Exercise Detail Sheet */}
      <Sheet
        visible={Boolean(detailItem)}
        onClose={() => setDetailItem(null)}
        title={detailItem?.localized_name || detailItem?.canonical_name || "جزئیات حرکت"}
        footer={
          detailItem ? (
            <Button
              label="افزودن به برنامه"
              fullWidth
              onPress={() => {
                onSelect(toLibraryItem(detailItem));
                setDetailItem(null);
                setSearch("");
                onClose();
              }}
            />
          ) : undefined
        }
      >
        {detailItem ? (
          <View style={{ gap: theme.spacing.md, alignItems: "center" }}>
            <ExerciseThumb url={resolveMediaUrl(detailItem.thumbnail_url)} size={96} />
            <View style={{ gap: 4, alignItems: "center" }}>
              <AppText variant="subtitle" weight="bold">
                {detailItem.localized_name || detailItem.canonical_name}
              </AppText>
              {detailItem.canonical_name !== detailItem.localized_name ? (
                <AppText variant="caption" tone="muted">
                  {detailItem.canonical_name}
                </AppText>
              ) : null}
            </View>

            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, justifyContent: "center" }}>
              {(detailItem.primary_muscles ?? []).map((m) => (
                <MetaChip key={m.canonical_name} label={`عضله اصلی: ${m.localized_name_fa || m.canonical_name}`} />
              ))}
              {(detailItem.equipment ?? []).map((eq) => (
                <MetaChip key={eq.canonical_name} label={`وسیله: ${eq.localized_name_fa || eq.canonical_name}`} />
              ))}
              {detailItem.category ? (
                <MetaChip label={`دسته‌بندی: ${detailItem.category}`} />
              ) : null}
              {detailItem.movement_pattern ? (
                <MetaChip label={`الگو: ${detailItem.movement_pattern}`} />
              ) : null}
              {detailItem.difficulty ? (
                <MetaChip label={`سطح: ${detailItem.difficulty}`} />
              ) : null}
            </View>
          </View>
        ) : null}
      </Sheet>
    </>
  );
}

/** The catalogue row and the plan draft row describe the same exercise. */
function toLibraryItem(item: ExerciseListItem): ExerciseLibraryItem {
  return {
    id: item.id,
    canonical_name: item.canonical_name,
    localized_name: item.localized_name,
    thumbnail_url: item.thumbnail_url,
    category: item.category,
    movement_pattern: item.movement_pattern,
    exercise_type: item.exercise_type,
    difficulty: item.difficulty,
    primary_muscles: item.primary_muscles ?? [],
    equipment: item.equipment ?? [],
    is_deprecated: item.is_deprecated,
  };
}

/**
 * Small exercise illustration with a graceful fallback.
 *
 * The dataset ships a start-frame WebP per exercise; when a movement has none (or
 * the object store is unreachable) the row keeps its shape with a dumbbell glyph
 * rather than collapsing or showing a broken-image box. A URL that fails to load
 * lands on the same glyph, so a stale catalogue entry never leaves a torn image
 * in a coach's plan.
 */
function ExerciseThumb({ url, size }: { url?: string | null; size: number }) {
  const theme = useTheme();
  // Keyed by URL, not a bare boolean: when the row is handed another exercise's
  // artwork (catalogue refetch, draft edited) the new URL gets its own attempt.
  const src = url ?? null;
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = src !== null && failedUrl !== src;

  return (
    <View
      testID="exercise-thumb"
      style={{
        width: size,
        height: size,
        borderRadius: theme.radius.md,
        backgroundColor: theme.colors.surfaceSubtle,
        overflow: "hidden",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {src && showImage ? (
        <Image
          testID="exercise-thumb-image"
          source={{ uri: src }}
          style={{ width: size, height: size }}
          contentFit="cover"
          transition={120}
          cachePolicy="memory-disk"
          accessible={false}
          onError={() => setFailedUrl(src)}
        />
      ) : (
        <Dumbbell
          testID="exercise-thumb-fallback"
          size={size * 0.45}
          color={theme.colors.textMuted}
          strokeWidth={1.8}
        />
      )}
    </View>
  );
}
