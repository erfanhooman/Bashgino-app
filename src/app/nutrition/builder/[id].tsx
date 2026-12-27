import { useQueryClient } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { ArrowRight, Plus, Users } from "lucide-react-native";
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";

import { AppScreen } from "@/components/AppScreen";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/form";
import { ErrorState, ProgressBar, SkeletonCard } from "@/components/ui/layout";
import { Sheet, useSnackbar } from "@/components/ui/overlay";
import { Badge, Card, EmptyState, MetaChip, SectionHeader } from "@/components/ui/surface";
import { AppText } from "@/components/ui/text";
import { NutritionMealCard } from "@/features/nutrition/NutritionMealCard";
import { useNutritionMeals } from "@/features/nutrition/useNutritionMeals";
import { useClients, useNutritionTemplate } from "@/hooks/queries";
import { usePlanAutoSave } from "@/hooks/usePlanAutoSave";
import { useRequireRole } from "@/hooks/useRequireRole";
import * as api from "@/services/api/endpoints";
import { qk } from "@/services/query";
import { useOrgId } from "@/store/session";
import { useTheme } from "@/theme";
import {
  MAX_MEALS,
  assignmentDiff,
  hasMetaErrors,
  hydrateMeals,
  hydrateNutritionMeta,
  nutritionTargetsFromMeta,
  serializeMeals,
  toPersianDigits,
  validateNutritionMeta,
  type NutritionMetaDraft,
} from "@bashgino/domain";

/**
 * Reusable nutrition template editor.
 *
 * Same document contract as the web builder: meta + targets + `meals[]`. Content
 * auto-saves to the server (debounced PATCH) once it validates; the trainee
 * assignment stays an explicit action because it creates copies and notifies
 * trainees. A template created by someone else opens read-only.
 */
export default function NutritionTemplateEditorScreen() {
  useRequireRole(["COACH", "ORG_ADMIN"]);

  const theme = useTheme();
  const orgId = useOrgId();
  const { id } = useLocalSearchParams<{ id: string }>();
  const templateId = typeof id === "string" ? id : undefined;
  const { show } = useSnackbar();
  const queryClient = useQueryClient();

  const query = useNutritionTemplate(orgId, templateId);
  const clients = useClients(orgId);

  const [meta, setMeta] = useState<NutritionMetaDraft>({
    name: "",
    description: "",
    calories: "",
    protein: "",
    carbs: "",
    fat: "",
  });
  const [metaOpen, setMetaOpen] = useState(false);
  const [metaSheetError, setMetaSheetError] = useState<string | null>(null);
  const [assignOpen, setAssignOpen] = useState(false);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [serverAssignees, setServerAssignees] = useState<string[]>([]);
  const [assignBusy, setAssignBusy] = useState(false);
  const assignBusyRef = useRef(false);
  const [assignError, setAssignError] = useState<string | null>(null);
  // The id whose server document is currently in `meta`/`meals`/`assignees`.
  // A state (not a ref) because the auto-save hook has to render with the bit:
  // a write may only start once this equals the route id.
  const [hydratedId, setHydratedId] = useState<string | null>(null);

  const draft = useNutritionMeals([]);
  const { setMeals: setDraftMeals } = draft;

  const readOnlySignal: boolean | null = query.data ? query.data.can_manage === false : null;
  const readOnly = readOnlySignal === true;

  // Hydrate once per loaded plan: re-running on every keystroke would fight
  // the draft (a save-triggered refetch must not copy the server document back).
  useEffect(() => {
    if (!query.data) return;
    if (hydratedId === query.data.id) return;
    const template = query.data;
    startTransition(() => {
      setMeta(hydrateNutritionMeta(template));
      setDraftMeals(hydrateMeals(template.meals));
      const ids = (template.assignments ?? [])
        .filter((assignment) => assignment.is_active !== false)
        .map((assignment) => assignment.client_profile);
      setAssignees(ids);
      setServerAssignees(ids);
      setHydratedId(template.id);
    });
  }, [query.data, hydratedId, setDraftMeals]);

  // The exact PATCH body doubles as the dirty fingerprint: identical payloads
  // mean the server already holds what the coach sees.
  const payload = useMemo(
    () => ({
      name: meta.name.trim(),
      description: meta.description.trim(),
      ...nutritionTargetsFromMeta(meta),
      meals: serializeMeals(draft.meals),
    }),
    [meta, draft.meals],
  );
  const payloadSignature = useMemo(() => JSON.stringify(payload), [payload]);
  const metaValid = useMemo(() => !hasMetaErrors(validateNutritionMeta(meta)), [meta]);

  const saveContent = useCallback(async () => {
    if (!orgId || !templateId) return;
    try {
      await api.updateNutritionTemplate(orgId as string, templateId as string, payload);
    } catch (error: unknown) {
      const reason =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : "ذخیره تغییرات انجام نشد؛ دوباره تلاش کنید.";
      throw new Error(reason);
    }
    void queryClient.invalidateQueries({ queryKey: ["nutrition-templates", orgId] });
    void queryClient.invalidateQueries({ queryKey: qk.nutritionTemplate(orgId, templateId) });
  }, [orgId, templateId, payload, queryClient]);

  // No Save button and no local draft: edits persist to the server on their
  // own once they validate.
  const autoSave = usePlanAutoSave({
    enabled: readOnlySignal === false && hydratedId !== null && hydratedId === templateId,
    valid: metaValid,
    signature: payloadSignature,
    save: saveContent,
  });
  const { flush: flushAutoSave } = autoSave;

  const clientRows = useMemo(
    () =>
      (clients.data ?? [])
        .filter((client) => client.status !== "ARCHIVED")
        .map((client) => ({ id: client.id, name: client.user?.full_name ?? "بدون نام" })),
    [clients.data],
  );

  /**
   * The one explicit write left on the screen: reconciling who receives the
   * plan. Content is flushed first so the copies sync the payload on screen.
   */
  const applyAssignment = async () => {
    if (assignBusyRef.current) return;
    setAssignError(null);
    if (!draft.ready) {
      setAssignError("برای تخصیص، ابتدا یک وعده با حداقل یک ماده غذایی اضافه کنید.");
      return;
    }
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
      await api.setNutritionTemplateAssignments(orgId as string, templateId as string, {
        client_profile_ids: assignees,
      });
      setServerAssignees(assignees);
      setAssignOpen(false);
      void queryClient.invalidateQueries({ queryKey: qk.nutritionTemplate(orgId, templateId ?? "") });
      void queryClient.invalidateQueries({ queryKey: ["nutrition-templates", orgId] });
      void queryClient.invalidateQueries({ queryKey: ["clients", orgId] });
      show(
        before.added.length || before.removed.length
          ? "تخصیص شاگردان اعمال شد."
          : "تخصیص شاگردان تغییری نداشت.",
        "success",
      );
    } catch (error: unknown) {
      const reason =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : "دوباره تلاش کنید.";
      setAssignError(`اعمال تخصیص شاگردان انجام نشد: ${reason}`);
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
        <ErrorState message="دریافت برنامه تغذیه ناموفق بود." onRetry={() => void query.refetch()} />
        <Button label="بازگشت" variant="ghost" onPress={() => router.back()} />
      </AppScreen>
    );
  }

  const { totals } = draft;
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
          {meta.description || "بدون توضیح"}
        </AppText>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
          {draft.ready ? <Badge label="آماده تخصیص" tone="success" /> : <Badge label="ناقص" tone="warning" />}
          {readOnly ? <Badge label="فقط مشاهده" tone="neutral" /> : null}
          {query.data.is_public_to_org === false ? <Badge label="خصوصی" tone="neutral" /> : null}
        </View>
      </View>

      <Card style={{ gap: 10 }}>
        <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap" }}>
          <MetaChip label={`${toPersianDigits(totals.meals)} وعده`} />
          <MetaChip label={`${toPersianDigits(totals.foods)} ماده غذایی`} />
          {meta.calories ? <MetaChip label={`${toPersianDigits(meta.calories)} کالری هدف`} /> : null}
          {meta.protein ? <MetaChip label={`${toPersianDigits(meta.protein)} گرم پروتئین`} /> : null}
        </View>

        {totals.meals > 0 ? (
          <View style={{ gap: 4 }}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <AppText variant="caption" tone="secondary">
                پیشرفت ساخت
              </AppText>
              <AppText variant="caption" numeric weight="semibold">
                {toPersianDigits(draft.ready ? 100 : Math.round((totals.foods / 4) * 100))}٪
              </AppText>
            </View>
            <ProgressBar value={draft.ready ? 100 : Math.min(95, (totals.foods / 4) * 100)} />
          </View>
        ) : null}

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

        <AppText variant="overline" tone="muted">
          {toPersianDigits(serverAssignees.length)} ورزشکار تخصیص‌یافته
        </AppText>
      </Card>

      <View style={{ gap: theme.spacing.sm }}>
        <SectionHeader
          title="وعده‌ها"
          hint={`${toPersianDigits(draft.meals.length)} از ${toPersianDigits(MAX_MEALS)}`}
        />
        {draft.meals.length === 0 ? (
          <EmptyState
            title="هنوز وعده‌ای اضافه نکرده‌اید"
            description="برای تخصیص برنامه، حداقل یک وعده با یک ماده غذایی لازم است."
            action={
              readOnly ? undefined : (
                <Button label="افزودن وعده" icon={Plus} onPress={draft.addMeal} />
              )
            }
          />
        ) : (
          draft.meals.map((meal, index) => (
            <NutritionMealCard
              key={meal.key}
              meal={meal}
              index={index}
              readOnly={readOnly}
              canMoveUp={index > 0}
              canMoveDown={index < draft.meals.length - 1}
              onPatch={(patch) => draft.patchMeal(meal.key, patch)}
              onRemove={() => draft.removeMeal(meal.key)}
              onDuplicate={() => draft.duplicateMeal(meal.key)}
              onMove={(direction) => draft.moveMeal(meal.key, direction)}
              onAddFood={() => draft.addFood(meal.key)}
              onPatchFood={(foodKey, patch) => draft.patchFood(meal.key, foodKey, patch)}
              onRemoveFood={(foodKey) => draft.removeFood(meal.key, foodKey)}
            />
          ))
        )}

        {readOnly ? null : (
          <Button
            label="افزودن وعده"
            variant="secondary"
            icon={Plus}
            disabled={draft.meals.length >= MAX_MEALS}
            onPress={draft.addMeal}
          />
        )}
      </View>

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
              const errors = validateNutritionMeta(meta);
              if (hasMetaErrors(errors)) {
                setMetaSheetError(errors.name ?? "مقادیر واردشده معتبر نیستند.");
                return;
              }
              setMetaSheetError(null);
              setMetaOpen(false);
            }}
          />
        }
      >
        <View style={{ gap: theme.spacing.sm }}>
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
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Input
                label="کالری روزانه"
                value={meta.calories}
                onChangeText={(calories) => setMeta({ ...meta, calories })}
                keyboardType="number-pad"
                numeric
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label="پروتئین (گ)"
                value={meta.protein}
                onChangeText={(protein) => setMeta({ ...meta, protein })}
                keyboardType="decimal-pad"
                numeric
              />
            </View>
          </View>
          <View style={{ flexDirection: "row", gap: theme.spacing.sm }}>
            <View style={{ flex: 1 }}>
              <Input
                label="کربوهیدرات (گ)"
                value={meta.carbs}
                onChangeText={(carbs) => setMeta({ ...meta, carbs })}
                keyboardType="decimal-pad"
                numeric
              />
            </View>
            <View style={{ flex: 1 }}>
              <Input
                label="چربی (گ)"
                value={meta.fat}
                onChangeText={(fat) => setMeta({ ...meta, fat })}
                keyboardType="decimal-pad"
                numeric
              />
            </View>
          </View>
          <AppText variant="caption" tone="muted">
            این برنامه صرفاً توصیه ورزشی است و جایگزین توصیه پزشکی یا درمانی نیست.
          </AppText>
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
          draft.ready
            ? "برای هر ورزشکار یک نسخه جداگانه ساخته می‌شود که تاریخچه و وضعیت خودش را دارد."
            : "برای تخصیص، ابتدا حداقل یک وعده با یک ماده غذایی اضافه کنید."
        }
        footer={
          <Button
            label={assignBusy ? "در حال اعمال تخصیص…" : "اعمال تخصیص شاگردان"}
            fullWidth
            loading={assignBusy}
            disabled={
              !draft.ready || assignBusy || (diff.added.length === 0 && diff.removed.length === 0)
            }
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
          {clientRows.length === 0 ? (
            <AppText variant="caption" tone="muted">
              ورزشکاری در این فضا نیست.
            </AppText>
          ) : (
            clientRows.map((client) => {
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
                    {client.name}
                  </AppText>
                </Card>
              );
            })
          )}
        </View>
      </Sheet>
    </AppScreen>
  );
}
