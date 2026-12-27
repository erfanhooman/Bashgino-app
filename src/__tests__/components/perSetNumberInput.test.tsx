/**
 * PerSetNumberInput (mobile) — the per-set reps/seconds field behaviour.
 *
 * The field used to reject clearing (NaN guard) and never selected its value
 * on focus, so typing appended to the number. These cases pin the fixed
 * behaviour: select-all on focus, clearable draft, live commit, blur restores.
 */
import { fireEvent, render } from "@testing-library/react-native";
import { useState } from "react";

import PerSetNumberInput from "@/features/training/PerSetNumberInput";
import { ThemeProvider } from "@/theme";

function Harness({ initial = 10, onCommit }: { initial?: number; onCommit?: (n: number) => void }) {
  const [value, setValue] = useState(initial);
  return (
    <PerSetNumberInput
      label="ست ۱"
      accessibilityLabel="تکرار ست ۱"
      value={value}
      onCommit={(next) => {
        onCommit?.(next);
        setValue(next);
      }}
    />
  );
}

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe("PerSetNumberInput", () => {
  it("selects the whole value on focus", async () => {
    const view = await wrap(<Harness />);
    expect(view.getByLabelText("تکرار ست ۱").props.selectTextOnFocus).toBe(true);
  });

  it("allows clearing the field and typing a fresh value", async () => {
    const onCommit = jest.fn();
    const view = await wrap(<Harness onCommit={onCommit} />);
    const input = view.getByLabelText("تکرار ست ۱");
    expect(input.props.value).toBe("10");

    await fireEvent(input, "focus");
    await fireEvent.changeText(input, "");
    expect(view.getByLabelText("تکرار ست ۱").props.value).toBe("");
    // Clearing is a mid-edit state, never a commit of zero.
    expect(onCommit).not.toHaveBeenCalledWith(0);

    await fireEvent.changeText(view.getByLabelText("تکرار ست ۱"), "12");
    expect(onCommit).toHaveBeenLastCalledWith(12);
    expect(view.getByLabelText("تکرار ست ۱").props.value).toBe("12");
  });

  it("accepts Persian digits", async () => {
    const onCommit = jest.fn();
    const view = await wrap(<Harness onCommit={onCommit} />);
    const input = view.getByLabelText("تکرار ست ۱");
    await fireEvent(input, "focus");
    await fireEvent.changeText(input, "۱۲");
    expect(onCommit).toHaveBeenLastCalledWith(12);
  });

  it("restores the committed value when blurred empty", async () => {
    const view = await wrap(<Harness initial={10} />);
    const input = view.getByLabelText("تکرار ست ۱");
    await fireEvent(input, "focus");
    await fireEvent.changeText(input, "");
    expect(view.getByLabelText("تکرار ست ۱").props.value).toBe("");
    await fireEvent(input, "blur");
    expect(view.getByLabelText("تکرار ست ۱").props.value).toBe("10");
  });
});
