/**
 * M7 — the exercise-detail mapper (card #48 mobile).
 *
 * The wire contract is not the view model: translation rows say
 * `language_code` / `localized_name`, media rows say `public_url` / `s3_key`,
 * and a custom exercise omits the muscle arrays entirely. This test pins the
 * mapping so the guide never reads a field the backend does not send.
 */
import type { ExerciseDetail, Muscle } from "@bashgino/types";

import { normalizeExerciseDetail } from "@/services/api/exerciseDetail";

function muscle(id: string, heatmapId: string | null, fa = "عضله"): Muscle {
  return {
    id,
    canonical_name: `Muscle ${id}`,
    localized_name_fa: fa,
    heatmap_id: heatmapId,
  };
}

describe("M7 · normalizeExerciseDetail", () => {
  it("maps language_code/localized_name and prefers the Persian translation", () => {
    const detail: ExerciseDetail = {
      id: "ex-1",
      canonical_name: "Barbell Bench Press",
      translations: [
        {
          id: "t-en",
          language_code: "en",
          localized_name: "Barbell Bench Press",
          description: "English description",
          instructions: "Step one",
          coach_tips: "Tip one",
        },
        {
          id: "t-fa",
          language_code: "fa",
          localized_name: "پرس سینه هالتر",
          description: "توضیح فارسی",
          instructions: "مرحله اول",
          coach_tips: "نکته اول",
        },
      ],
      primary_muscles: [muscle("m-1", "chest", "سینه")],
      secondary_muscles: [muscle("m-2", "triceps", "پشت بازو")],
      media: [],
    };

    const view = normalizeExerciseDetail(detail);

    expect(view.name).toBe("پرس سینه هالتر");
    expect(view.translations).toHaveLength(2);
    expect(view.translations[1]).toEqual({
      language: "fa",
      name: "پرس سینه هالتر",
      description: "توضیح فارسی",
      instructions: "مرحله اول",
      coachTips: "نکته اول",
    });
    expect(view.translations[0]?.language).toBe("en");
  });

  it("prefers public_url over s3_key and orders media by order_index", () => {
    const detail: ExerciseDetail = {
      id: "ex-1",
      canonical_name: "Squat",
      media: [
        {
          id: "m-late",
          media_type: "IMAGE",
          order_index: 2,
          s3_key: "exercises/squat/peak.webp",
          public_url: "https://cdn.example/squat/peak.webp",
        },
        {
          id: "m-early",
          media_type: "IMAGE",
          order_index: 1,
          s3_key: "https://cdn.example/squat/start.webp",
          public_url: null,
        },
      ],
    };

    const view = normalizeExerciseDetail(detail);

    expect(view.mediaUrls).toEqual([
      "https://cdn.example/squat/start.webp",
      "https://cdn.example/squat/peak.webp",
    ]);
  });

  it("defaults absent/missing muscle payloads to empty arrays (custom exercises)", () => {
    const view = normalizeExerciseDetail({
      id: "custom-1",
      name: "Custom Sled Push",
      instructions: "Push the sled.",
    });

    expect(view.name).toBe("Custom Sled Push");
    expect(view.primaryMuscles).toEqual([]);
    expect(view.secondaryMuscles).toEqual([]);
    expect(view.primaryIds).toEqual([]);
    expect(view.secondaryIds).toEqual([]);
    expect(view.mediaUrls).toEqual([]);
    expect(view.translations).toEqual([]);
  });

  it("dedupes ids and applies the primary-wins rule", () => {
    const view = normalizeExerciseDetail({
      id: "ex-1",
      primary_muscles: [
        muscle("p-1", "chest"),
        muscle("p-2", "chest"),
        muscle("p-3", null),
        muscle("p-4", ""),
      ],
      secondary_muscles: [muscle("s-1", "chest"), muscle("s-2", "triceps"), muscle("s-3", "triceps")],
    });

    expect(view.primaryIds).toEqual(["chest"]);
    // chest is primary; it must not be painted as secondary.
    expect(view.secondaryIds).toEqual(["triceps"]);
  });
});
