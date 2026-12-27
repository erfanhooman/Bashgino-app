import { useState } from "react";

import { parseLocalizedNumber, toAsciiDigits } from "@bashgino/domain";

import { Input } from "@/components/ui/form";

/**
 * One editable per-set value (reps or seconds) — the mobile twin of the web
 * `PerSetNumberInput`.
 *
 * The old field was a bare controlled input: the value never selected on
 * focus (typing appended to it), and an empty string was rejected by the
 * NaN guard, so you could not clear the box to retype either.
 *
 * Here the draft is local while editing:
 *   - focus selects the whole value (`selectTextOnFocus`), so the first
 *     keystroke replaces it;
 *   - the box may be empty or mid-type without snapping back — clearing is
 *     allowed;
 *   - every valid keystroke commits live (as before), and blur commits the
 *     last valid text or restores the committed value when empty;
 *   - Persian/Arabic digits are accepted and normalized.
 *
 * The draft remembers which committed value it belongs to (`base`): an
 * external change (mode switch, preset, another field) moves `value` away
 * from `base` and the stale draft is dropped without an effect or a
 * setState-in-render — the field simply shows the new committed value.
 *
 * Edited values stay canonical ASCII numbers in state/API payloads; the
 * mobile convention keeps the field text ASCII too (every other numeric input
 * in the app does the same — sets, rest, weight).
 */
export default function PerSetNumberInput({
  value,
  onCommit,
  label,
  accessibilityLabel,
  editable = true,
  min = 0,
  max = 999,
}: {
  value: number;
  onCommit: (value: number) => void;
  label: string;
  accessibilityLabel: string;
  editable?: boolean;
  min?: number;
  max?: number;
}) {
  const [draft, setDraft] = useState<{ text: string; base: number } | null>(null);

  // A draft is only valid while the committed value is still the one it was
  // typed against; an external change (mode switch, preset) drops it.
  const active = draft !== null && draft.base === value ? draft : null;
  const display = active !== null ? active.text : value > 0 ? String(value) : "";

  const clamp = (parsed: number) => Math.max(min, Math.min(max, Math.round(parsed)));

  const commit = (raw: string, base: number) => {
    const parsed = parseLocalizedNumber(raw);
    if (!Number.isFinite(parsed)) return base;
    const next = clamp(parsed);
    if (next !== base) onCommit(next);
    return next;
  };

  return (
    <Input
      label={label}
      accessibilityLabel={accessibilityLabel}
      value={display}
      keyboardType="number-pad"
      numeric
      editable={editable}
      selectTextOnFocus
      onFocus={() => setDraft({ text: value > 0 ? String(value) : "", base: value })}
      onChangeText={(raw) => {
        // Keep only digits (Persian/Arabic included) so junk never lands in
        // the box; an empty string is a valid mid-edit draft.
        const cleaned = toAsciiDigits(raw).replace(/[^\d]/g, "");
        const base = value;
        if (cleaned === "") {
          setDraft({ text: "", base });
          return;
        }
        const parsed = Number(cleaned);
        if (!Number.isFinite(parsed)) {
          setDraft({ text: cleaned, base });
          return;
        }
        const next = clamp(parsed);
        // Record the committed value as the new base so the draft survives
        // the re-render the commit triggers.
        setDraft({ text: cleaned, base: next });
        if (next !== base) onCommit(next);
      }}
      onBlur={() => {
        if (active !== null && active.text !== "") commit(active.text, value);
        setDraft(null);
      }}
    />
  );
}
