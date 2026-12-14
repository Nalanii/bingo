// src/lib/use-dialog-a11y.test.tsx
// @vitest-environment jsdom
import { useRef } from "react";
import { render, screen } from "@testing-library/react";
import { fireEvent } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDialogA11y } from "./use-dialog-a11y";

function Harness({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useDialogA11y(ref, onClose);
  return (
    <div ref={ref} role="dialog" aria-label="Test dialog" tabIndex={-1}>
      <button type="button">First</button>
      <button type="button">Last</button>
    </div>
  );
}

function TestApp({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <div>
      <button type="button">Outside trigger</button>
      {open && <Harness onClose={onClose} />}
    </div>
  );
}

describe("useDialogA11y", () => {
  it("moves focus to the first focusable element inside the dialog on mount", () => {
    render(<Harness onClose={vi.fn()} />);
    expect(screen.getByText("First")).toHaveFocus();
  });

  it("calls onClose when Escape is pressed", () => {
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("wraps Tab from the last focusable element back to the first", () => {
    render(<Harness onClose={vi.fn()} />);
    screen.getByText("Last").focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(screen.getByText("First")).toHaveFocus();
  });

  it("wraps Shift+Tab from the first focusable element to the last", () => {
    render(<Harness onClose={vi.fn()} />);
    expect(screen.getByText("First")).toHaveFocus();
    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(screen.getByText("Last")).toHaveFocus();
  });

  it("returns focus to the previously-focused element when the dialog unmounts", () => {
    const { rerender } = render(<TestApp open={false} onClose={vi.fn()} />);
    const trigger = screen.getByText("Outside trigger");
    trigger.focus();
    expect(trigger).toHaveFocus();

    rerender(<TestApp open={true} onClose={vi.fn()} />);
    expect(screen.getByText("First")).toHaveFocus();

    rerender(<TestApp open={false} onClose={vi.fn()} />);
    expect(trigger).toHaveFocus();
  });

  it("does not re-run its setup effect when onClose changes identity but the dialog stays mounted", () => {
    const onCloseA = vi.fn();
    const onCloseB = vi.fn();
    const { rerender } = render(<Harness onClose={onCloseA} />);

    const last = screen.getByText("Last");
    last.focus();
    expect(last).toHaveFocus();

    rerender(<Harness onClose={onCloseB} />);
    // A re-run of the setup effect would have refocused "First" — it must not.
    expect(last).toHaveFocus();

    // Escape must call the latest onClose, not the one captured at mount.
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onCloseA).not.toHaveBeenCalled();
    expect(onCloseB).toHaveBeenCalledTimes(1);
  });

  it("ignores focusable-looking elements with tabindex -1 when wrapping Tab", () => {
    function WithFileInput() {
      const ref = useRef<HTMLDivElement>(null);
      useDialogA11y(ref, vi.fn());
      return (
        <div ref={ref} role="dialog" aria-label="Test dialog" tabIndex={-1}>
          <button type="button">First</button>
          <button type="button">Last</button>
          <input type="file" tabIndex={-1} aria-label="Hidden file" />
        </div>
      );
    }
    render(<WithFileInput />);
    screen.getByText("Last").focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(screen.getByText("First")).toHaveFocus();
  });

  describe("nested dialogs", () => {
    function Child({ onClose }: { onClose: () => void }) {
      const ref = useRef<HTMLDivElement>(null);
      useDialogA11y(ref, onClose);
      return (
        <div ref={ref} role="dialog" aria-label="Child dialog" tabIndex={-1}>
          <button type="button">Child first</button>
          <button type="button">Child last</button>
        </div>
      );
    }

    function Parent({
      showChild,
      onClose,
      onChildClose,
    }: {
      showChild: boolean;
      onClose: () => void;
      onChildClose: () => void;
    }) {
      const ref = useRef<HTMLDivElement>(null);
      useDialogA11y(ref, onClose);
      return (
        <>
          <div ref={ref} role="dialog" aria-label="Parent dialog" tabIndex={-1}>
            <button type="button">Parent first</button>
            <button type="button">Parent last</button>
          </div>
          {showChild && <Child onClose={onChildClose} />}
        </>
      );
    }

    it("gives Escape and Tab to the topmost dialog, then back to the parent", () => {
      const onClose = vi.fn();
      const onChildClose = vi.fn();
      const { rerender } = render(
        <Parent showChild={false} onClose={onClose} onChildClose={onChildClose} />,
      );
      screen.getByText("Parent last").focus();

      rerender(<Parent showChild={true} onClose={onClose} onChildClose={onChildClose} />);
      expect(screen.getByText("Child first")).toHaveFocus();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(onChildClose).toHaveBeenCalledTimes(1);
      expect(onClose).not.toHaveBeenCalled();

      screen.getByText("Child last").focus();
      fireEvent.keyDown(document, { key: "Tab" });
      expect(screen.getByText("Child first")).toHaveFocus();

      rerender(<Parent showChild={false} onClose={onClose} onChildClose={onChildClose} />);
      expect(screen.getByText("Parent last")).toHaveFocus();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);
      expect(onChildClose).toHaveBeenCalledTimes(1);
    });

    it("focuses the parent dialog when the child closes and nothing was focused before it opened", () => {
      const noop = vi.fn();
      const { rerender } = render(<Parent showChild={false} onClose={noop} onChildClose={noop} />);
      (document.activeElement as HTMLElement).blur();
      expect(document.body).toHaveFocus();

      rerender(<Parent showChild={true} onClose={noop} onChildClose={noop} />);
      expect(screen.getByText("Child first")).toHaveFocus();

      rerender(<Parent showChild={false} onClose={noop} onChildClose={noop} />);
      expect(screen.getByRole("dialog", { name: "Parent dialog" })).toContainElement(
        document.activeElement as HTMLElement,
      );
    });

    it("focuses the parent dialog when the previously-focused control was removed meanwhile", () => {
      const noop = vi.fn();
      const { rerender } = render(<Parent showChild={false} onClose={noop} onChildClose={noop} />);
      const parentLast = screen.getByText("Parent last");
      parentLast.focus();

      rerender(<Parent showChild={true} onClose={noop} onChildClose={noop} />);
      expect(screen.getByText("Child first")).toHaveFocus();

      parentLast.remove();
      rerender(<Parent showChild={false} onClose={noop} onChildClose={noop} />);
      expect(screen.getByRole("dialog", { name: "Parent dialog" })).toContainElement(
        document.activeElement as HTMLElement,
      );
    });

    it("does not leak stack entries when parent and child unmount together", () => {
      const noop = vi.fn();
      const { rerender } = render(
        <div>{<Parent showChild={true} onClose={noop} onChildClose={noop} />}</div>,
      );
      // Unmount the parent (and its still-mounted child) in one go.
      rerender(<div />);

      const onClose = vi.fn();
      rerender(<TestApp open={true} onClose={onClose} />);
      expect(screen.getByText("First")).toHaveFocus();

      fireEvent.keyDown(document, { key: "Escape" });
      expect(onClose).toHaveBeenCalledTimes(1);

      screen.getByText("Last").focus();
      fireEvent.keyDown(document, { key: "Tab" });
      expect(screen.getByText("First")).toHaveFocus();
    });
  });

  describe("page scroll lock", () => {
    afterEach(() => {
      document.documentElement.style.overflow = "";
      document.body.style.overflow = "";
      document.body.style.paddingRight = "";
    });

    function NestedPair({ showParent, showChild }: { showParent: boolean; showChild: boolean }) {
      return (
        <>
          {showParent && <Harness onClose={vi.fn()} />}
          {showParent && showChild && <SecondDialog />}
        </>
      );
    }

    function SecondDialog() {
      const ref = useRef<HTMLDivElement>(null);
      useDialogA11y(ref, vi.fn());
      return (
        <div ref={ref} role="dialog" aria-label="Second dialog" tabIndex={-1}>
          <button type="button">Second</button>
        </div>
      );
    }

    it("locks html and body overflow while a dialog is mounted", () => {
      render(<Harness onClose={vi.fn()} />);
      expect(document.documentElement.style.overflow).toBe("hidden");
      expect(document.body.style.overflow).toBe("hidden");
    });

    it("restores the original inline overflow values on unmount", () => {
      document.documentElement.style.overflow = "auto";
      document.body.style.overflow = "scroll";
      const { unmount } = render(<Harness onClose={vi.fn()} />);
      expect(document.documentElement.style.overflow).toBe("hidden");
      unmount();
      expect(document.documentElement.style.overflow).toBe("auto");
      expect(document.body.style.overflow).toBe("scroll");
    });

    it("keeps the lock when a nested child closes and releases it when the parent closes", () => {
      const { rerender } = render(<NestedPair showParent={true} showChild={false} />);
      rerender(<NestedPair showParent={true} showChild={true} />);
      expect(document.body.style.overflow).toBe("hidden");

      rerender(<NestedPair showParent={true} showChild={false} />);
      expect(document.documentElement.style.overflow).toBe("hidden");
      expect(document.body.style.overflow).toBe("hidden");

      rerender(<NestedPair showParent={false} showChild={false} />);
      expect(document.documentElement.style.overflow).toBe("");
      expect(document.body.style.overflow).toBe("");
    });

    it("pads body by the scrollbar width while locked and restores it after", () => {
      const clientWidth = vi
        .spyOn(document.documentElement, "clientWidth", "get")
        .mockReturnValue(window.innerWidth - 15);
      document.body.style.paddingRight = "4px";
      const { unmount } = render(<Harness onClose={vi.fn()} />);
      expect(document.body.style.paddingRight).toBe("19px");
      unmount();
      expect(document.body.style.paddingRight).toBe("4px");
      clientWidth.mockRestore();
    });
  });

  it("keeps Tab within the dialog even when focus starts on the container itself", () => {
    render(<Harness onClose={vi.fn()} />);
    const container = screen.getByRole("dialog");
    container.focus();
    expect(container).toHaveFocus();

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(screen.getByText("Last")).toHaveFocus();
  });
});
