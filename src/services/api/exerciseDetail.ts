/**
 * Exercise-detail normalisation (card #48).
 *
 * The wire contract and the UI do not speak the same names: the API says
 * `language_code` / `localized_name` / `s3_key`, while the guide wants a
 * language-neutral view model. Normalising here — instead of inside the sheet
 * — keeps the divergence in one tested place, so a second caller never reads a
 * field the API does not send.
 *
 * The muscle ids follow the web heatmap's primary-wins rule: an id that is
 * listed as both primary and secondary is painted (and counted) as primary.
 */
import type { ExerciseDetail, Muscle } from "@bashgino/types";

import { resolveMediaUrl } from "./media";

export interface NormalizedExerciseTranslation {
  language: string;
  name: string;
  description: string | null;
  instructions: string | null;
  coachTips: string | null;
}

export interface NormalizedExerciseDetail {
  id: string;
  /** Persian name when available, else canonical/custom name. */
  name: string | null;
  translations: NormalizedExerciseTranslation[];
  /** Artwork URLs in `order_index` order; `public_url` wins over `s3_key`. */
  mediaUrls: string[];
  primaryMuscles: Muscle[];
  secondaryMuscles: Muscle[];
  /** Deduplicated heatmap ids; unknown ids are kept here and ignored by the figure. */
  primaryIds: string[];
  secondaryIds: string[];
}

function isNonEmpty(value: string | null | undefined): value is string {
  return typeof value === "string" && value.length > 0;
}

function uniqueIds(muscles: Muscle[]): string[] {
  const ids = muscles.map((muscle) => muscle.heatmap_id).filter(isNonEmpty);
  return [...new Set(ids)];
}

/** `ExerciseDetail` (backend keys) → the guide's view model. */
export function normalizeExerciseDetail(detail: ExerciseDetail): NormalizedExerciseDetail {
  const translations: NormalizedExerciseTranslation[] = (detail.translations ?? []).map(
    (translation) => ({
      language: translation.language_code,
      name: translation.localized_name,
      description: translation.description ?? null,
      instructions: translation.instructions ?? null,
      coachTips: translation.coach_tips ?? null,
    }),
  );

  const persian =
    translations.find((translation) => translation.language === "fa") ?? translations[0] ?? null;

  const primaryMuscles = detail.primary_muscles ?? [];
  const secondaryMuscles = detail.secondary_muscles ?? [];

  const primaryIds = uniqueIds(primaryMuscles);
  const primarySet = new Set(primaryIds);
  const secondaryIds = uniqueIds(secondaryMuscles).filter((id) => !primarySet.has(id));

  const mediaUrls: string[] = [];
  for (const media of [...(detail.media ?? [])].sort(
    (a, b) => (a.order_index ?? 0) - (b.order_index ?? 0),
  )) {
    const url = resolveMediaUrl(media.public_url || media.s3_key || null);
    if (url && !mediaUrls.includes(url)) mediaUrls.push(url);
  }

  return {
    id: detail.id,
    // Custom exercises come back as `{ name, instructions }` with no
    // translations and no muscles; both fall through to empty/None.
    name: persian?.name || detail.canonical_name || detail.name || null,
    translations,
    mediaUrls,
    primaryMuscles,
    secondaryMuscles,
    primaryIds,
    secondaryIds,
  };
}
