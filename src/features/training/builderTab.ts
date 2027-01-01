/**
 * `?tab=` section shortcuts for the training template editor.
 *
 * The library screen links into the same builder with a one-shot query param
 * (`?tab=info|days|students`). Two facts make the raw param unsafe to compare
 * against directly:
 *
 * - expo-router types a search param as `string | string[]`; a duplicated key
 *   (`?tab=info&tab=days`) really arrives as an array, so it is normalised to
 *   its first entry before any comparison;
 * - the `info` shortcut may only pop the meta sheet when the coach is allowed
 *   to edit the plan. A read-only plan must land on the plain scroll instead,
 *   and while the template is still loading that permission is unknown.
 */
export type BuilderTabIntent = "meta" | "assign" | "scroll";

/** First value of a search param; arrays are folded before any comparison. */
export function firstTabValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * Map a shortcut onto the editor's two sheets.
 *
 * - `meta`   → the info sheet (editable plans only)
 * - `assign` → the trainee assignment sheet (read-only plans may still assign)
 * - `scroll` → a known section that intentionally opens nothing: the phone
 *              editor is a single scroll, so `days` is already on screen
 * - `null`   → not actionable yet: an unknown/absent value, or `info` before
 *              the template has told us whether it is editable
 *
 * `readOnly` is tri-state: `null` means "not loaded yet", which is why `info`
 * waits instead of assuming the coach may edit.
 */
export function resolveBuilderTabIntent(
  tab: string | string[] | undefined,
  readOnly: boolean | null,
): BuilderTabIntent | null {
  const value = firstTabValue(tab);
  if (value === "info") {
    if (readOnly === null) return null;
    return readOnly ? "scroll" : "meta";
  }
  if (value === "students" || value === "trainees") return "assign";
  if (value === "days") return "scroll";
  return null;
}

/**
 * One-shot guard for the shortcut.
 *
 * The first actionable intent is returned exactly once and the tab is marked
 * consumed — including the `scroll` no-op, so every recognised value behaves
 * the same way. A pending (`null`) intent never burns the claim; a second
 * call, a refetch or an in-place param change can never reopen a sheet the
 * coach already closed.
 */
export function claimBuilderTab(
  consumed: { current: boolean },
  intent: BuilderTabIntent | null,
): BuilderTabIntent | null {
  if (consumed.current || intent === null) return null;
  consumed.current = true;
  return intent;
}
