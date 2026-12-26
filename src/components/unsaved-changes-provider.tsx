"use client";

import { useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/components/confirm-dialog";
import { UnsavedChangesContext, type DirtyForm } from "@/lib/use-unsaved-changes";

function preventUnload(event: BeforeUnloadEvent) {
  event.preventDefault();
}

/**
 * The dirty forms and the exit waiting on an answer. Kept outside React state
 * so that reads and clears take effect without waiting for a render.
 * `onExitDropped` runs when the last dirty form goes away by itself (saved,
 * say) while an exit is waiting: there's nothing left to ask about.
 */
function createStore(onExitDropped: () => void) {
  const forms = new Set<DirtyForm>();
  let pending: (() => void) | null = null;

  // The browser's own "leave site?" prompt, attached only while needed.
  function syncUnloadListener() {
    if (forms.size > 0) window.addEventListener("beforeunload", preventUnload);
    else window.removeEventListener("beforeunload", preventUnload);
  }

  return {
    isDirty: () => forms.size > 0,
    add(form: DirtyForm) {
      forms.add(form);
      syncUnloadListener();
    },
    remove(form: DirtyForm) {
      forms.delete(form);
      syncUnloadListener();
      if (forms.size > 0 || !pending) return;
      pending = null;
      onExitDropped();
    },
    releaseAll() {
      for (const form of forms) form.released = true;
      forms.clear();
      syncUnloadListener();
    },
    setPending(proceed: () => void) {
      pending = proceed;
    },
    takePending() {
      const proceed = pending;
      pending = null;
      return proceed;
    },
  };
}

/** Holds the app's unsaved-changes state and shows the confirm before leaving. */
export function UnsavedChangesProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [store] = useState(() => createStore(() => setConfirming(false)));

  const value = useMemo(
    () => ({
      isDirty: store.isDirty,
      add: store.add,
      remove: store.remove,
      confirmLeave(proceed: () => void) {
        if (!store.isDirty()) {
          proceed();
          return;
        }
        store.setPending(proceed);
        setConfirming(true);
      },
      navigate(href: string, { replace, scroll }: { replace?: boolean; scroll?: boolean }) {
        router[replace ? "replace" : "push"](href, { scroll });
      },
    }),
    [store, router],
  );

  function keepEditing() {
    store.takePending();
    setConfirming(false);
  }

  function discard() {
    const proceed = store.takePending();
    // Dropped while the dialog was animating out, e.g. by a save that went
    // through: its redirect is what happens next.
    if (!proceed) return;
    store.releaseAll();
    setConfirming(false);
    proceed();
  }

  return (
    <UnsavedChangesContext.Provider value={value}>
      {children}
      {confirming && (
        <ConfirmDialog
          ariaLabel="Unsaved changes"
          message="Leave without saving? Your changes will be lost."
          cancelLabel="Keep editing"
          confirmLabel="Discard"
          onCancel={keepEditing}
          onConfirm={discard}
        />
      )}
    </UnsavedChangesContext.Provider>
  );
}
