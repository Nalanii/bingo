"use client";

import { useEffect, useRef, type RefObject } from "react";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "textarea:not([disabled])",
  'input:not([disabled]):not([type="hidden"])',
  "select:not([disabled])",
  "[tabindex]",
]
  .map((clause) => `${clause}:not([tabindex="-1"])`)
  .join(", ");

interface DialogEntry {
  container: HTMLElement;
}

/**
 * Active dialog instances, oldest first. The last entry is the topmost. Each
 * entry object doubles as its dialog's identity token.
 */
const dialogStack: DialogEntry[] = [];

interface SavedScrollStyles {
  htmlOverflow: string;
  bodyOverflow: string;
  bodyPaddingRight: string;
}

/** Inline styles captured when the page scroll was locked; null when unlocked. */
let savedScrollStyles: SavedScrollStyles | null = null;

/**
 * Stops the page behind the dialogs from scrolling. Sets `overflow: hidden`
 * on both `html` and `body` (iOS Safari doesn't reliably honor it on `body`
 * alone) and pads `body` by the scrollbar width so desktop layouts don't
 * shift sideways when the scrollbar disappears. Idempotent.
 */
function lockPageScroll() {
  if (savedScrollStyles) return;
  const html = document.documentElement;
  const body = document.body;
  savedScrollStyles = {
    htmlOverflow: html.style.overflow,
    bodyOverflow: body.style.overflow,
    bodyPaddingRight: body.style.paddingRight,
  };

  const scrollbarWidth = window.innerWidth - html.clientWidth;
  if (scrollbarWidth > 0) {
    const currentPadding = parseFloat(window.getComputedStyle(body).paddingRight) || 0;
    body.style.paddingRight = `${currentPadding + scrollbarWidth}px`;
  }
  html.style.overflow = "hidden";
  body.style.overflow = "hidden";
}

/** Restores the inline styles `lockPageScroll` replaced. Idempotent. */
function unlockPageScroll() {
  if (!savedScrollStyles) return;
  const html = document.documentElement;
  const body = document.body;
  html.style.overflow = savedScrollStyles.htmlOverflow;
  body.style.overflow = savedScrollStyles.bodyOverflow;
  body.style.paddingRight = savedScrollStyles.bodyPaddingRight;
  savedScrollStyles = null;
}

/**
 * Standard dialog behavior: while any dialog is mounted, the page behind it
 * can't scroll (the lock is released when the last dialog unmounts). On
 * mount, moves focus to the first
 * focusable element inside `containerRef` and remembers what was focused
 * before; while mounted, traps Tab/Shift+Tab within the container and calls
 * `onClose` on Escape; on unmount, restores focus to the remembered element.
 *
 * Takes `onClose` by ref internally so the setup/teardown effect only runs
 * on mount/unmount, not whenever the caller passes a new closure identity
 * (e.g. an inline arrow function) on re-render — re-running it would
 * re-capture "previously focused" mid-interaction and yank focus back to
 * the first control.
 *
 * Dialogs can nest (e.g. a confirm or photo lightbox opened over a dialog).
 * Only the topmost dialog handles Escape and Tab; "topmost" means most
 * recently mounted. Parent and child mounting in the same commit would be
 * ordered child-first (child effects run before parent effects), so nested
 * dialogs must mount after their parent, which is how this app uses them.
 * If the remembered element is gone (or was just `body`) when a nested dialog
 * closes, focus falls back to the dialog now on top so it never gets dropped
 * onto `body`.
 */
export function useDialogA11y(containerRef: RefObject<HTMLElement | null>, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const previouslyFocused = document.activeElement as HTMLElement | null;

    const getFocusable = () =>
      Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    const initialTarget = getFocusable()[0] ?? container;
    initialTarget.focus();

    const token: DialogEntry = { container };
    if (dialogStack.length === 0) lockPageScroll();
    dialogStack.push(token);

    function handleKeyDown(event: KeyboardEvent) {
      if (dialogStack[dialogStack.length - 1] !== token) return;
      if (event.key === "Escape") {
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab") return;

      const elements = getFocusable();
      if (elements.length === 0) return;
      const first = elements[0];
      const last = elements[elements.length - 1];

      const focusIsOutsideFocusableList = !elements.includes(document.activeElement as HTMLElement);
      if (focusIsOutsideFocusableList) {
        // Focus is on the container itself (or somewhere else untracked) —
        // send it to a definite end of the list rather than letting native
        // Tab order decide, which could escape the dialog.
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
        return;
      }

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      const index = dialogStack.indexOf(token);
      if (index !== -1) dialogStack.splice(index, 1);
      if (dialogStack.length === 0) unlockPageScroll();

      const restoreTarget =
        previouslyFocused?.isConnected && previouslyFocused !== document.body
          ? previouslyFocused
          : null;
      const parentContainer = dialogStack[dialogStack.length - 1]?.container;
      if (restoreTarget) {
        restoreTarget.focus();
      } else if (parentContainer?.isConnected) {
        parentContainer.focus();
      } else {
        previouslyFocused?.focus();
      }
    };
    // Intentionally omitting onClose: it's read via onCloseRef so this
    // effect only needs to re-run when containerRef itself changes.
  }, [containerRef]);
}
