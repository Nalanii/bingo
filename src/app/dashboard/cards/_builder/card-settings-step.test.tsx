// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CardSettingsStep } from "./card-settings-step";
import type { CardSettings } from "./types";

const base: CardSettings = {
  name: "My card",
  gridSize: 5,
  hasFreeSpace: true,
  layout: "RANDOM",
  visibleToFriends: true,
  customFreeSpaceLabel: null,
};

function setup(overrides: Partial<CardSettings> = {}, mode: "create" | "edit" = "create") {
  const onComplete = vi.fn();
  render(
    <CardSettingsStep
      mode={mode}
      defaultValues={{ ...base, ...overrides }}
      onComplete={onComplete}
    />,
  );
  return onComplete;
}

const customSwitch = () => screen.getByRole("switch", { name: "Custom free space" });

describe("CardSettingsStep custom free space", () => {
  it("hides the custom switch when free space is off", () => {
    setup({ hasFreeSpace: false });
    expect(screen.queryByRole("switch", { name: "Custom free space" })).not.toBeInTheDocument();
  });

  it("shows the switch off by default and reveals the text box when toggled", () => {
    setup();
    expect(customSwitch()).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByLabelText("Center square")).not.toBeInTheDocument();

    fireEvent.click(customSwitch());
    expect(screen.getByLabelText("Center square")).toBeInTheDocument();
  });

  it("blocks Next with an error when custom is on and the text is blank", () => {
    const onComplete = setup();
    fireEvent.click(customSwitch());
    fireEvent.change(screen.getByLabelText("Center square"), { target: { value: "   " } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Write your center square's goal");

    fireEvent.change(screen.getByLabelText("Center square"), { target: { value: "x" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("sends the trimmed label when custom is on", () => {
    const onComplete = setup();
    fireEvent.click(customSwitch());
    fireEvent.change(screen.getByLabelText("Center square"), {
      target: { value: "  Run a marathon  " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ customFreeSpaceLabel: "Run a marathon" }),
    );
  });

  it("sends null when custom is off", () => {
    const onComplete = setup();
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ customFreeSpaceLabel: null }),
    );
  });

  it("never sends a label when free space is switched off", () => {
    const onComplete = setup({ customFreeSpaceLabel: "Run a marathon" });
    fireEvent.click(screen.getByRole("switch", { name: "Free space in the center" }));
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ hasFreeSpace: false, customFreeSpaceLabel: null }),
    );
  });

  it("locks the switch in edit mode but keeps the text editable", () => {
    const onComplete = setup({ customFreeSpaceLabel: "Run a marathon" }, "edit");
    expect(customSwitch()).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Center square"), { target: { value: "Swim a mile" } });
    fireEvent.click(screen.getByRole("button", { name: "Next" }));

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ customFreeSpaceLabel: "Swim a mile" }),
    );
  });
});
