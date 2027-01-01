/**
 * Card #53 / mobile — the exercise catalogue wire contract.
 *
 * The picker never builds URLs itself; these pin the two additions the backend
 * (Hugh green 533 + Tehran pin) merged:
 *
 *   GET /api/v1/exercises/?parent_muscle_group=<key|fa|en>
 *   GET /api/v1/muscles/groups/   (AllowAny, fixed taxonomy order)
 *
 * and the product rule on top of them: a request carries exactly one of
 * `muscle` / `parent_muscle_group`. The server would AND them, which reads to a
 * coach as a silently empty library.
 */
import type { ExerciseListItem, MuscleGroup } from "@bashgino/types";

import { apiRequest } from "@/services/api/client";
import { getExercises, getMuscleGroups } from "@/services/api/endpoints";

jest.mock("@/services/api/client", () => ({
  apiRequest: jest.fn(),
  saveTokens: jest.fn(),
}));

const mockedRequest = apiRequest as unknown as jest.Mock;

const groups: MuscleGroup[] = [
  { key: "chest", label_fa: "سینه", label_en: "Chest", muscle_count: 5, exercise_count: 61 },
  { key: "back", label_fa: "پشت و زیربغل", label_en: "Back", muscle_count: 6, exercise_count: 84 },
  { key: "shoulders", label_fa: "شانه", label_en: "Shoulders", muscle_count: 4, exercise_count: 57 },
  { key: "arms", label_fa: "بازو و ساعد", label_en: "Arms", muscle_count: 8, exercise_count: 92 },
  { key: "core", label_fa: "مرکز بدن", label_en: "Core", muscle_count: 3, exercise_count: 38 },
  { key: "legs", label_fa: "پا", label_en: "Legs", muscle_count: 7, exercise_count: 96 },
  { key: "full_body", label_fa: "کل بدن", label_en: "Full body", muscle_count: 0, exercise_count: 0 },
];

const row: ExerciseListItem = {
  id: "ex-1",
  canonical_name: "Barbell Back Squat",
  localized_name: "اسکوات پشت با هالتر",
  thumbnail_url: null,
  category: "strength",
  movement_pattern: "squat",
  exercise_type: "compound",
  difficulty: "intermediate",
  primary_muscles: [],
  equipment: [],
  is_deprecated: false,
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe("card #53 · exercise muscle filters", () => {
  it("sends parent_muscle_group for a parent chip and keeps the page params", async () => {
    mockedRequest.mockResolvedValueOnce({ count: 1, next: null, results: [row] });

    await getExercises({
      q: "squat",
      page: 2,
      pageSize: 30,
      parentMuscleGroup: "legs",
      equipment: "barbell",
    });

    expect(mockedRequest).toHaveBeenCalledWith(
      "/api/v1/exercises/?q=squat&page=2&page_size=30&parent_muscle_group=legs&equipment=barbell",
    );
  });

  it("sends muscle alone when narrowing to a leaf", async () => {
    mockedRequest.mockResolvedValueOnce([row]);

    await getExercises({ muscle: "Pectoralis Major" });

    expect(mockedRequest).toHaveBeenCalledWith(
      "/api/v1/exercises/?muscle=Pectoralis+Major",
    );
  });

  it("refuses a request that carries both muscle scopes", () => {
    expect(() =>
      getExercises({ muscle: "Pectoralis Major", parentMuscleGroup: "chest" }),
    ).toThrow(/either muscle or parentMuscleGroup/);
    expect(mockedRequest).not.toHaveBeenCalled();
  });

  it("reads the paginated envelope for parent-filtered pages", async () => {
    mockedRequest.mockResolvedValueOnce({
      count: 96,
      next: "https://api.bashgino.ir/api/v1/exercises/?parent_muscle_group=legs&page=2",
      previous: null,
      page_size: 30,
      results: [row],
    });

    const page = await getExercises({ parentMuscleGroup: "legs", pageSize: 30 });

    if (Array.isArray(page)) throw new Error("expected a DRF page envelope");
    expect(page.count).toBe(96);
    expect(page.results[0]?.canonical_name).toBe("Barbell Back Squat");
  });
});

describe("card #53 · muscle groups reference list", () => {
  it("asks the AllowAny endpoint anonymously and keeps the server's order and counts", async () => {
    mockedRequest.mockResolvedValueOnce(groups);

    const payload = await getMuscleGroups();

    expect(mockedRequest).toHaveBeenCalledWith("/api/v1/muscles/groups/", {
      anonymous: true,
    });
    expect(payload.map((group) => group.key)).toEqual([
      "chest",
      "back",
      "shoulders",
      "arms",
      "core",
      "legs",
      "full_body",
    ]);
    // Zero is a fact, not a missing group: `full_body` ships 0 and stays in the list.
    expect(payload[6]).toMatchObject({ key: "full_body", exercise_count: 0 });
  });
});
