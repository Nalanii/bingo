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

describe("CardSettingsStep hide center square", () => {
  const hideToggle = () => screen.getByRole("button", { name: "Hide center square from friends" });
  const next = () => fireEvent.click(screen.getAllByRole("button", { name: "Next" })[0]);
  const custom = { customFreeSpaceLabel: "Run a marathon" };

  it("shows the toggle only while the custom free space is on", () => {
    setup();
    expect(
      screen.queryByRole("button", { name: "Hide center square from friends" }),
    ).not.toBeInTheDocument();
    fireEvent.click(customSwitch());
    expect(hideToggle()).toHaveAttribute("aria-pressed", "false");
  });

  it.each(["create", "edit"] as const)("sends the flag when hidden in %s mode", (mode) => {
    const onComplete = setup(custom, mode);
    fireEvent.click(hideToggle());
    expect(hideToggle()).toHaveAttribute("aria-pressed", "true");
    next();
    expect(onComplete.mock.calls[0][0]).toStrictEqual({
      ...base,
      ...custom,
      customFreeSpaceHiddenFromFriends: true,
    });
  });

  it("omits the flag once unhidden", () => {
    const onComplete = setup({ ...custom, customFreeSpaceHiddenFromFriends: true });
    fireEvent.click(hideToggle());
    next();
    expect(onComplete.mock.calls[0][0]).toStrictEqual({ ...base, ...custom });
  });

  it.each(["Custom free space", "Free space in the center"])(
    "omits the flag when %s is switched off",
    (name) => {
      const onComplete = setup({ ...custom, customFreeSpaceHiddenFromFriends: true });
      fireEvent.click(screen.getByRole("switch", { name }));
      next();
      expect(onComplete.mock.calls[0][0]).not.toHaveProperty("customFreeSpaceHiddenFromFriends");
    },
  );

  it("sends the flag with a saved draft", async () => {
    const onSaveDraft = vi.fn().mockResolvedValue(undefined);
    render(
      <CardSettingsStep
        defaultValues={{ ...base, ...custom }}
        onComplete={vi.fn()}
        onSaveDraft={onSaveDraft}
      />,
    );
    fireEvent.click(hideToggle());
    fireEvent.click(screen.getAllByRole("button", { name: "Save draft" })[0]);
    await waitFor(() =>
      expect(onSaveDraft).toHaveBeenCalledWith(
        expect.objectContaining({ customFreeSpaceHiddenFromFriends: true }),
      ),
    );
  });

  it("notes that the toggle waits for sharing only while the card is hidden", () => {
    setup(custom);
    expect(screen.queryByText(/Your whole card is hidden/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("switch", { name: "Visible to friends" }));
    expect(screen.getByText(/Your whole card is hidden from friends/)).toBeInTheDocument();
    fireEvent.click(hideToggle());
    expect(hideToggle()).toHaveAttribute("aria-pressed", "true");
  });
});
