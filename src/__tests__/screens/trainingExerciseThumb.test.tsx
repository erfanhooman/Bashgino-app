/**
 * Mobile slice of card #63 — exercise artwork in coach training-day rows.
 *
 * The plan editor joins a plan's prescriptions against the exercise catalogue:
 * `useExerciseArtwork` maps exercise id → start-frame WebP, and every row in
 * `PlanDayCard` renders that picture beside the movement name. The catalogue is
 * allowed to have no artwork for a movement, and the object store is allowed to
 * be unreachable — both must land on the same dumbbell glyph inside the same
 * fixed box. A broken-image icon, or a row that grows/shrinks when a thumbnail
 * gives up, is the bug this suite guards.
 *
 * These assertions ride `PlanDayCard`'s public surface (the picker's 48 px and
 * the detail sheet's 96 px thumbnails are the same component at other sizes).
 */
import { fireEvent, render, screen } from "@testing-library/react-native";
import type { PlanDayDraft } from "@bashgino/domain";

import { PlanDayCard } from "@/features/training/PlanDayCard";
import { ThemeProvider } from "@/theme";

const THUMB = "https://media.bashgino.test/exercises/ex-1/start.webp";
const NEXT_THUMB = "https://media.bashgino.test/exercises/ex-1/end.webp";
const NAME = "پرس سینه با هالتر";

const noop = () => undefined;

function draftDay(): PlanDayDraft {
  return {
    key: "day-1",
    name: "روز سینه",
    collapsed: false,
    weekday: 0,
    scheduledDate: null,
    exercises: [
      {
        key: "row-1",
        exerciseId: "ex-1",
        name: "Barbell Bench Press",
        canonicalName: "Barbell Bench Press",
        muscleLabels: [],
        equipmentLabels: [],
        sets: 4,
        reps: "8-10",
        repsList: null,
        supersetGroup: null,
        durationSeconds: null,
        weightKg: null,
        rpe: null,
        restSeconds: 90,
        tempo: "",
        instructions: "",
      },
    ],
  };
}

function card({
  images,
  names,
}: {
  images: Record<string, string>;
  names: Record<string, string>;
}) {
  return (
    <ThemeProvider>
      <PlanDayCard
        day={draftDay()}
        index={0}
        canMoveUp={false}
        canMoveDown={false}
        onPatch={noop}
        onRemove={noop}
        onDuplicate={noop}
        onMove={noop}
        onAddExercise={noop}
        onPatchExercise={noop}
        onRemoveExercise={noop}
        onDuplicateExercise={noop}
        exerciseImages={images}
        exerciseNames={names}
      />
    </ThemeProvider>
  );
}

const renderDay = (images: Record<string, string> = { "ex-1": THUMB }) =>
  render(card({ images, names: { "ex-1": NAME } }));

/** The catalogue's frame request failed the way a 404 reaches the component. */
const failLoad = async () =>
  fireEvent(screen.getByTestId("exercise-thumb-image"), "error", {
    nativeEvent: { error: "404 Not Found" },
  });

/**
 * expo-image normalises a single source into an array before it reaches the
 * native view, so read the URI back through that shape instead of pinning the
 * normalisation.
 */
function thumbUri(): string | undefined {
  const source = screen.getByTestId("exercise-thumb-image").props.source;
  return Array.isArray(source) ? source[0]?.uri : source?.uri;
}

describe("card #63 · exercise artwork fallback (mobile)", () => {
  it("renders the catalogue thumbnail in a 40 px box beside the movement name", async () => {
    await renderDay();

    expect(screen.getByTestId("exercise-thumb")).toHaveStyle({ width: 40, height: 40 });
    expect(thumbUri()).toBe(THUMB);
    expect(screen.queryByTestId("exercise-thumb-fallback")).toBeNull();
    // The localised catalogue name wins over the API's canonical English one,
    // and the artwork adds no second copy of it to the tree.
    expect(screen.getAllByText(NAME)).toHaveLength(1);
  });

  it("a movement without artwork keeps the 40 px box with the dumbbell glyph", async () => {
    await renderDay({});

    expect(screen.getByTestId("exercise-thumb")).toHaveStyle({ width: 40, height: 40 });
    expect(screen.queryByTestId("exercise-thumb-image")).toBeNull();
    expect(screen.getByTestId("exercise-thumb-fallback")).toBeTruthy();
    expect(screen.getByText(NAME)).toBeTruthy();
  });

  it("a 404 swaps in the same fallback and the box stays 40 px", async () => {
    await renderDay();
    await failLoad();

    expect(screen.queryByTestId("exercise-thumb-image")).toBeNull();
    expect(screen.getByTestId("exercise-thumb-fallback")).toBeTruthy();
    // Same box, same geometry as before the failure: the row cannot change
    // height, so the list does not jump under a coach's thumb.
    expect(screen.getByTestId("exercise-thumb")).toHaveStyle({ width: 40, height: 40 });
    expect(screen.getByText(NAME)).toBeTruthy();
  });

  it("a new thumbnail retries after an earlier failure", async () => {
    const { rerender } = await renderDay();
    await failLoad();
    expect(screen.queryByTestId("exercise-thumb-image")).toBeNull();

    await rerender(card({ images: { "ex-1": NEXT_THUMB }, names: { "ex-1": NAME } }));

    expect(thumbUri()).toBe(NEXT_THUMB);
    expect(screen.queryByTestId("exercise-thumb-fallback")).toBeNull();
  });

  it("keeps the artwork decorative while the row still exposes its name and actions", async () => {
    await renderDay();

    expect(screen.getByTestId("exercise-thumb-image").props.accessible).toBe(false);
    expect(screen.getAllByText(NAME)).toHaveLength(1);
    expect(screen.getByRole("button", { name: "جزئیات حرکت" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "تکرار حرکت" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "حذف حرکت" })).toBeTruthy();
  });
});


describe("card #156 · rename from the day-card header (mobile)", () => {
  function renderCard(onPatch: jest.Mock, readOnly = false) {
    return render(
      <ThemeProvider>
        <PlanDayCard
          day={draftDay()}
          index={0}
          readOnly={readOnly}
          canMoveUp={false}
          canMoveDown={false}
          onPatch={onPatch}
          onRemove={noop}
          onDuplicate={noop}
          onMove={noop}
          onAddExercise={noop}
          onPatchExercise={noop}
          onRemoveExercise={noop}
          onDuplicateExercise={noop}
        />
      </ThemeProvider>,
    );
  }

  it("edits the day name from the header and renders no «نام روز» body field", async () => {
    const onPatch = jest.fn();
    await renderCard(onPatch);

    const input = screen.getByLabelText("نام روز تمرینی ۱");
    expect(input.props.value).toBe("روز سینه");
    expect(screen.queryByText("نام روز")).toBeNull();
    expect(screen.getAllByDisplayValue("روز سینه")).toHaveLength(1);

    await fireEvent.changeText(input, "روز پا");
    expect(onPatch).toHaveBeenCalledWith({ name: "روز پا" });
    expect(onPatch).not.toHaveBeenCalledWith({ collapsed: true });
  });

  it("collapses only from the chevron button", async () => {
    const onPatch = jest.fn();
    await renderCard(onPatch);

    await fireEvent.press(screen.getByRole("button", { name: "روز سینه — بستن" }));
    expect(onPatch).toHaveBeenCalledWith({ collapsed: true });
  });

  it("read-only keeps the name non-editable and hides the collapse control", async () => {
    const onPatch = jest.fn();
    await renderCard(onPatch, true);

    expect(screen.getByLabelText("نام روز تمرینی ۱").props.editable).toBe(false);
    expect(screen.queryByRole("button", { name: "روز سینه — باز کردن" })).toBeNull();
  });
});
