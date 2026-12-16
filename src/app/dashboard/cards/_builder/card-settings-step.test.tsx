// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);

    expect(onComplete).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Write your center square's goal");

    fireEvent.change(screen.getByLabelText("Center square"), { target: { value: "x" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("focuses the blank custom label when the top Next is pressed", () => {
    setup();
    fireEvent.click(customSwitch());
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(screen.getByLabelText("Center square")).toHaveFocus();
  });

  it("focuses the name first when it is blank", () => {
    setup({ name: " " });
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
    expect(screen.getByLabelText("Card name")).toHaveFocus();
  });

  it("sends the trimmed label when custom is on", () => {
    const onComplete = setup();
    fireEvent.click(customSwitch());
    fireEvent.change(screen.getByLabelText("Center square"), {
      target: { value: "  Run a marathon  " },
    });
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ customFreeSpaceLabel: "Run a marathon" }),
    );
  });

  it("sends null when custom is off", () => {
    const onComplete = setup();
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ customFreeSpaceLabel: null }),
    );
  });

  it("never sends a label when free space is switched off", () => {
    const onComplete = setup({ customFreeSpaceLabel: "Run a marathon" });
    fireEvent.click(screen.getByRole("switch", { name: "Free space in the center" }));
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ hasFreeSpace: false, customFreeSpaceLabel: null }),
    );
  });

  it("locks the switch in edit mode but keeps the text editable", () => {
    const onComplete = setup({ customFreeSpaceLabel: "Run a marathon" }, "edit");
    expect(customSwitch()).toBeDisabled();

    fireEvent.change(screen.getByLabelText("Center square"), { target: { value: "Swim a mile" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);

    expect(onComplete).toHaveBeenCalledWith(
      expect.objectContaining({ customFreeSpaceLabel: "Swim a mile" }),
    );
  });
});

describe("CardSettingsStep save draft", () => {
  function setupDraft(
    overrides: Partial<CardSettings> = {},
    result?: { ok: false; error: string },
  ) {
    const onSaveDraft = vi.fn().mockResolvedValue(result);
    render(
      <CardSettingsStep
        defaultValues={{ ...base, ...overrides }}
        onComplete={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    return onSaveDraft;
  }
  const saveDraftButton = () => screen.getAllByRole("button", { name: "Save draft" })[0];

  it("saves the current settings when a name is given", async () => {
    const onSaveDraft = setupDraft({ name: "  Summer  " });
    fireEvent.click(saveDraftButton());
    await waitFor(() => expect(onSaveDraft).toHaveBeenCalledWith({ ...base, name: "Summer" }));
  });

  it("requires a name and does not save without one", () => {
    const onSaveDraft = setupDraft({ name: "  " });
    fireEvent.click(saveDraftButton());
    expect(onSaveDraft).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent("Give your card a name");
  });

  it("focuses the name input when Save draft is pressed with a blank name", () => {
    setupDraft({ name: "  " });
    for (const button of screen.getAllByRole("button", { name: "Save draft" })) {
      (document.activeElement as HTMLElement | null)?.blur();
      fireEvent.click(button);
      expect(screen.getByLabelText("Card name")).toHaveFocus();
    }
  });

  it("saves an empty custom free space as an empty label", async () => {
    const onSaveDraft = setupDraft({ customFreeSpaceLabel: "" });
    fireEvent.click(saveDraftButton());
    await waitFor(() =>
      expect(onSaveDraft).toHaveBeenCalledWith(
        expect.objectContaining({ customFreeSpaceLabel: "" }),
      ),
    );
  });

  it("has no Save draft button without onSaveDraft", () => {
    setup();
    expect(screen.queryByRole("button", { name: "Save draft" })).not.toBeInTheDocument();
  });

  it("shows an error returned from saving", async () => {
    setupDraft({}, { ok: false, error: "Could not save" });
    fireEvent.click(saveDraftButton());
    expect(await screen.findByRole("alert")).toHaveTextContent("Could not save");
  });
});
