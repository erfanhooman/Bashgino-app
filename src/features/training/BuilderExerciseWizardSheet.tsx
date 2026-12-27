import { useQuery } from "@tanstack/react-query";
import { Check, Search } from "lucide-react-native";
import { useMemo, useState } from "react";
import { Pressable, ScrollView, View } from "react-native";

import {
  createExerciseDraft,
  newSupersetGroup,
  toPersianDigits,
  type ExerciseLibraryItem,
  type PlanExerciseDraft,
} from "@bashgino/domain";
import type { ExerciseListItem } from "@bashgino/types";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { Sheet } from "@/components/ui/overlay";
import { AppText } from "@/components/ui/text";
import { useTheme } from "@/theme";
import * as api from "@/services/api/endpoints";

import { PerSetTargetFields } from "./PlanDayCard";

interface BuilderExerciseWizardProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: (items: PlanExerciseDraft[]) => void;
}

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
 * Card #169 — Android parity for the two-step add-exercise wizard.
 * Step 1 selects several exercises; step 2 configures per-set reps/times.
 */
export function BuilderExerciseWizardSheet({
  visible,
  onClose,
  onConfirm,
}: BuilderExerciseWizardProps) {
  const theme = useTheme();
  const [step, setStep] = useState<"select" | "configure">("select");
  const [search, setSearch] = useState("");
  const [parentGroup, setParentGroup] = useState("");
  const [selected, setSelected] = useState<PlanExerciseDraft[]>([]);
  const [pickMode, setPickMode] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);

  const groupsQuery = useQuery({
    queryKey: ["muscle-groups"],
    queryFn: api.getMuscleGroups,
    enabled: visible,
    staleTime: 60 * 60_000,
    networkMode: "always",
  });
  const query = useQuery({
    queryKey: ["builder-exercise-picker", search, parentGroup],
    queryFn: () =>
      api.getExercises({
        q: search || undefined,
        parentMuscleGroup: parentGroup || undefined,
        pageSize: 30,
      }),
    enabled: visible,
    staleTime: 5 * 60_000,
    networkMode: "always",
  });
  const rows = useMemo<ExerciseListItem[]>(() => {
    const payload = query.data;
    if (!payload) return [];
    return Array.isArray(payload) ? payload : payload.results;
  }, [query.data]);
  const groups = groupsQuery.data ?? [];

  const toggleSelect = (item: ExerciseListItem) => {
    setSelected((current) => {
      const exists = current.some((entry) => entry.exerciseId === item.id);
      return exists
        ? current.filter((entry) => entry.exerciseId !== item.id)
        : [...current, createExerciseDraft(toLibraryItem(item))];
    });
  };

  const patch = (key: string, update: Partial<PlanExerciseDraft>) => {
    setSelected((current) =>
      current.map((entry) => (entry.key === key ? { ...entry, ...update } : entry)),
    );
  };

  const groupStep2Picked = () => {
    if (picked.length < 2) return;
    const group = newSupersetGroup();
    setSelected((current) => {
      const selectedRows = current.filter((entry) => picked.includes(entry.key));
      const rest = current.filter((entry) => !picked.includes(entry.key));
      const firstIndex = current.findIndex((entry) => picked.includes(entry.key));
      if (firstIndex < 0) return current;
      return [
        ...rest.slice(0, firstIndex),
        ...selectedRows.map((entry) => ({ ...entry, supersetGroup: group })),
        ...rest.slice(firstIndex),
      ];
    });
    setPicked([]);
    setPickMode(false);
  };

  const move = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    if (target < 0 || target >= selected.length) return;
    setSelected((current) => {
      const next = [...current];
      const moved = next[target] as PlanExerciseDraft;
      next[target] = next[index] as PlanExerciseDraft;
      next[index] = moved;
      return next;
    });
  };

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      title={step === "select" ? "۱. انتخاب حرکات" : "۲. پیکربندی"}
      description="افزودن حرکت به روز تمرینی"
      footer={
        <View style={{ flexDirection: "row", gap: 8 }}>
          {step === "configure" ? (
            <Button
              label="بازگشت به کتابخانه"
              variant="secondary"
              size="sm"
              onPress={() => setStep("select")}
            />
          ) : null}
          <Button
            label={
              step === "select"
                ? `ادامه و پیکربندی${selected.length ? ` (${toPersianDigits(selected.length)})` : ""}`
                : `افزودن ${toPersianDigits(selected.length)} حرکت به برنامه`
            }
            size="sm"
            disabled={step === "select" ? selected.length === 0 : selected.length === 0}
            onPress={() => {
              if (step === "select") {
                setStep("configure");
              } else {
                onConfirm(selected);
                onClose();
              }
            }}
          />
        </View>
      }
    >
      {step === "select" ? (
        <View style={{ gap: theme.spacing.sm }}>
          <Input
            placeholder="جستجوی نام حرکت"
            value={search}
            onChangeText={setSearch}
            leading={<Search size={17} color={theme.colors.textMuted} strokeWidth={2} />}
          />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            <Button
              label="همه عضلات"
              size="sm"
              variant={parentGroup === "" ? "primary" : "secondary"}
              onPress={() => setParentGroup("")}
            />
            {groups.map((group) => (
              <Button
                key={group.key}
                label={group.label_fa}
                size="sm"
                variant={parentGroup === group.key ? "primary" : "secondary"}
                onPress={() => setParentGroup(parentGroup === group.key ? "" : group.key)}
              />
            ))}
          </ScrollView>
          {query.isLoading ? (
            <AppText variant="caption" tone="muted">در حال جست‌وجو…</AppText>
          ) : rows.length === 0 ? (
            <AppText variant="caption" tone="muted">حرکتی پیدا نشد.</AppText>
          ) : (
            rows.slice(0, 30).map((item) => {
              const isSelected = selected.some((entry) => entry.exerciseId === item.id);
              return (
                <Pressable
                  key={item.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                  onPress={() => toggleSelect(item)}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 8,
                    padding: 10,
                    borderRadius: theme.radius.md,
                    borderWidth: 1,
                    borderColor: isSelected ? theme.colors.primary : theme.colors.border,
                    backgroundColor: isSelected ? theme.colors.primarySubtle : theme.colors.surface,
                  }}
                >
                  <View style={{ flex: 1, gap: 2 }}>
                    <AppText variant="body" weight="semibold" numberOfLines={1}>
                      {item.localized_name || item.canonical_name}
                    </AppText>
                    <AppText variant="caption" tone="muted" numberOfLines={1}>
                      {item.primary_muscles?.[0]?.localized_name_fa || item.canonical_name}
                    </AppText>
                  </View>
                  <View
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 13,
                      alignItems: "center",
                      justifyContent: "center",
                      borderWidth: 1,
                      borderColor: isSelected ? theme.colors.primary : theme.colors.borderStrong,
                      backgroundColor: isSelected ? theme.colors.primary : "transparent",
                    }}
                  >
                    {isSelected ? <Check size={14} color={theme.colors.onPrimary} /> : null}
                  </View>
                </Pressable>
              );
            })
          )}
          {selected.length > 0 ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {selected.map((entry) => (
                <View
                  key={entry.key}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 4,
                    borderRadius: 999,
                    borderWidth: 1,
                    borderColor: theme.colors.border,
                    backgroundColor: theme.colors.surface,
                    paddingHorizontal: 8,
                    paddingVertical: 4,
                  }}
                >
                  <AppText variant="overline">{entry.name}</AppText>
                </View>
              ))}
              <Button
                label="حذف همه"
                size="sm"
                variant="ghost"
                onPress={() => {
                  setSelected([]);
                }}
              />
            </View>
          ) : null}
        </View>
      ) : (
        <View style={{ gap: theme.spacing.sm }}>
          <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
            <AppText variant="caption" weight="semibold">{toPersianDigits(selected.length)} حرکت</AppText>
            <AppText variant="caption" tone="muted">
              {toPersianDigits(selected.reduce((total, entry) => total + entry.sets, 0))} ست کل
            </AppText>
          </View>
          <View style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <Button
              label={pickMode ? `ساخت سوپرست (${toPersianDigits(picked.length)})` : "ساخت سوپرست جدید"}
              size="sm"
              variant="secondary"
              disabled={pickMode && picked.length < 2}
              onPress={() => {
                if (pickMode) groupStep2Picked();
                else {
                  setPickMode(true);
                  setPicked([]);
                }
              }}
            />
            {pickMode ? (
              <Button
                label="انصراف"
                size="sm"
                variant="ghost"
                onPress={() => {
                  setPickMode(false);
                  setPicked([]);
                }}
              />
            ) : null}
          </View>
          {selected.map((entry, index) => (
            <View
              key={entry.key}
              style={{
                gap: theme.spacing.sm,
                borderWidth: 1,
                borderColor: entry.supersetGroup ? theme.colors.primary : theme.colors.border,
                borderRadius: theme.radius.md,
                backgroundColor: theme.colors.surface,
                padding: theme.spacing.sm,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                {pickMode ? (
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: picked.includes(entry.key) }}
                    onPress={() =>
                      setPicked((current) =>
                        current.includes(entry.key)
                          ? current.filter((key) => key !== entry.key)
                          : [...current, entry.key],
                      )
                    }
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: 8,
                      borderWidth: 1,
                      alignItems: "center",
                      justifyContent: "center",
                      borderColor: picked.includes(entry.key) ? theme.colors.primary : theme.colors.borderStrong,
                      backgroundColor: picked.includes(entry.key) ? theme.colors.primary : "transparent",
                    }}
                  >
                    {picked.includes(entry.key) ? <Check size={14} color={theme.colors.onPrimary} /> : null}
                  </Pressable>
                ) : (
                  <AppText variant="caption" weight="bold">{toPersianDigits(index + 1)}.</AppText>
                )}
                <AppText variant="body" weight="semibold" numberOfLines={1} style={{ flex: 1 }}>
                  {entry.name}
                </AppText>
                <Button label="↑" size="sm" variant="ghost" disabled={index === 0} onPress={() => move(index, -1)} />
                <Button label="↓" size="sm" variant="ghost" disabled={index === selected.length - 1} onPress={() => move(index, 1)} />
                <Button
                  label="حذف"
                  size="sm"
                  variant="ghost"
                  onPress={() => setSelected((current) => current.filter((row) => row.key !== entry.key))}
                />
              </View>
              <View style={{ flexDirection: "row", gap: 8, alignItems: "flex-end" }}>
                <View style={{ flex: 1 }}>
                  <Input
                    label="ست"
                    value={String(entry.sets)}
                    keyboardType="number-pad"
                    numeric
                    onChangeText={(raw) => {
                      const parsed = Number(raw.replace(/\D/g, "")) || 1;
                      patch(entry.key, { sets: Math.max(1, Math.min(50, parsed)) });
                    }}
                  />
                </View>
                <View style={{ flex: 1 }}>
                  <Input
                    label="استراحت (ثانیه)"
                    value={String(entry.restSeconds)}
                    keyboardType="number-pad"
                    numeric
                    onChangeText={(raw) => {
                      const parsed = Number(raw.replace(/\D/g, "")) || 0;
                      patch(entry.key, { restSeconds: parsed });
                    }}
                  />
                </View>
              </View>
              <PerSetTargetFields
                exercise={entry}
                onPatch={(update) => patch(entry.key, update)}
              />
              {entry.supersetGroup ? (
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <AppText variant="overline" tone="brand">بدون استراحت بین حرکات سوپرست</AppText>
                  <Button label="لغو سوپرست" size="sm" variant="ghost" onPress={() => patch(entry.key, { supersetGroup: null })} />
                </View>
              ) : null}
            </View>
          ))}
        </View>
      )}
    </Sheet>
  );
}
