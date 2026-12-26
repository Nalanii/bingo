// @vitest-environment jsdom
import { StrictMode, useEffect } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useLeaveGuard, useUnsavedChanges } from "@/lib/use-unsaved-changes";
import { UnsavedChangesProvider } from "./unsaved-changes-provider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn() }) }));

const MESSAGE = "Leave without saving? Your changes will be lost.";

let guard: ReturnType<typeof useLeaveGuard>;
let release: () => void;

function Form({ dirty }: { dirty: boolean }) {
  const form = useUnsavedChanges(dirty);
  useEffect(() => {
    release = form.release;
  });
  return null;
}

function Probe() {
  const current = useLeaveGuard();
  useEffect(() => {
    guard = current;
  });
  return <button type="button">Leave</button>;
}

function ui(...forms: (boolean | null)[]) {
  return (
    <StrictMode>
      <UnsavedChangesProvider>
        <Probe />
        {forms.map((dirty, i) => (dirty === null ? null : <Form key={i} dirty={dirty} />))}
      </UnsavedChangesProvider>
    </StrictMode>
  );
}

function unloadPrevented() {
  const event = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

function ask(proceed: () => void) {
  screen.getByRole("button", { name: "Leave" }).focus();
  act(() => guard.confirmLeave(proceed));
}

const dialogGone = () =>
  waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());

beforeEach(() => {
  vi.clearAllMocks();
});

describe("beforeunload", () => {
  it("is prevented only while a form is dirty", () => {
    const { rerender } = render(ui(false));
    expect(unloadPrevented()).toBe(false);

    rerender(ui(true));
    expect(unloadPrevented()).toBe(true);

    rerender(ui(false));
    expect(unloadPrevented()).toBe(false);
  });

  it("stays prevented while any one form is still dirty", () => {
    const { rerender } = render(ui(true, true));

    rerender(ui(true, false));
    expect(unloadPrevented()).toBe(true);
  });

  it("is not prevented after the dirty form unmounts", () => {
    const { rerender } = render(ui(true));

    rerender(ui(null));
    expect(unloadPrevented()).toBe(false);
  });

  it("is not prevented after release(), even across a re-render that is still dirty", () => {
    const { rerender } = render(ui(true));

    release();
    expect(unloadPrevented()).toBe(false);
    expect(guard.isDirty()).toBe(false);

    rerender(ui(true));
    expect(unloadPrevented()).toBe(false);
  });

  it("ignores release() while clean, so later edits are still guarded", () => {
    const { rerender } = render(ui(false));

    release();
    rerender(ui(true));

    expect(unloadPrevented()).toBe(true);
  });

  it("guards again after a released form goes clean and then dirty", () => {
    const { rerender } = render(ui(true));
    release();

    rerender(ui(false));
    rerender(ui(true));

    expect(unloadPrevented()).toBe(true);
  });
});

describe("confirmLeave", () => {
  it("proceeds at once, with no dialog, when nothing is dirty", () => {
    render(ui(false));
    const proceed = vi.fn();

    ask(proceed);

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("asks first, with focus on Keep editing", () => {
    render(ui(true));
    const proceed = vi.fn();

    ask(proceed);

    expect(screen.getByRole("alertdialog")).toHaveTextContent(MESSAGE);
    expect(screen.getByRole("button", { name: "Keep editing" })).toHaveFocus();
    expect(proceed).not.toHaveBeenCalled();
  });

  it.each([
    ["Keep editing", () => fireEvent.click(screen.getByRole("button", { name: "Keep editing" }))],
    ["Escape", () => fireEvent.keyDown(document, { key: "Escape" })],
  ])("stays put on %s and returns focus", async (_name, dismiss) => {
    render(ui(true));
    const proceed = vi.fn();
    ask(proceed);

    dismiss();
    await dialogGone();

    expect(proceed).not.toHaveBeenCalled();
    expect(unloadPrevented()).toBe(true);
    const leave = screen.getByRole("button", { name: "Leave" });
    await waitFor(() => expect(leave).toHaveFocus());
  });

  it("releases every dirty form, closes, then proceeds on Discard", async () => {
    render(ui(true, true));
    const proceed = vi.fn(() => expect(guard.isDirty()).toBe(false));
    ask(proceed);

    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await dialogGone();

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(unloadPrevented()).toBe(false);
  });

  it("keeps one dialog and replaces what runs when asked again", async () => {
    render(ui(true));
    const first = vi.fn();
    const second = vi.fn();
    ask(first);
    act(() => guard.confirmLeave(second));

    expect(screen.getAllByRole("alertdialog")).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Discard" }));
    await dialogGone();

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe("when the last dirty form is saved while asking", () => {
  it("closes the confirm and drops the exit", async () => {
    render(ui(true));
    const proceed = vi.fn();
    ask(proceed);

    act(() => release());

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    // The dropped exit must not come back with a later question.
    act(() => guard.confirmLeave(vi.fn()));
    expect(proceed).not.toHaveBeenCalled();
  });

  it("closes the confirm when the form unmounts", () => {
    const { rerender } = render(ui(true));
    ask(vi.fn());

    rerender(ui(null));

    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("keeps asking while another form is still dirty", () => {
    const { rerender } = render(ui(true, true));
    ask(vi.fn());

    rerender(ui(true, null));

    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });

  it("doesn't leave when the save lands just after Discard is pressed", () => {
    vi.useFakeTimers();
    try {
      render(ui(true));
      const proceed = vi.fn();
      ask(proceed);

      fireEvent.click(screen.getByRole("button", { name: "Discard" }));
      act(() => release());
      act(() => vi.runAllTimers());

      expect(proceed).not.toHaveBeenCalled();
      expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
