"use client";

import { createContext, useCallback, useContext, useLayoutEffect, useRef } from "react";

/** One form's membership in the set of forms with unsaved changes. */
export interface DirtyForm {
  released: boolean;
}

export interface LeaveGuard {
  isDirty: () => boolean;
  /** Runs `proceed` at once when clean, otherwise only if the user discards. */
  confirmLeave: (proceed: () => void) => void;
}

export interface UnsavedChangesContextValue extends LeaveGuard {
  add: (form: DirtyForm) => void;
  remove: (form: DirtyForm) => void;
  /** Client-side navigation for guarded links; absent without a provider. */
  navigate?: (href: string, options: { replace?: boolean; scroll?: boolean }) => void;
}

/** Inert without a provider, so components work (and test) on their own. */
export const UnsavedChangesContext = createContext<UnsavedChangesContextValue>({
  isDirty: () => false,
  confirmLeave: (proceed) => proceed(),
  add: () => {},
  remove: () => {},
});

/** For exits: ask before doing anything that would throw away unsaved changes. */
export function useLeaveGuard(): LeaveGuard {
  return useContext(UnsavedChangesContext);
}

/**
 * For forms: guards every exit while `isDirty` is true. Call `release()` once
 * the changes are safe (e.g. saved, just before redirecting); it takes effect
 * immediately and lasts until `isDirty` goes false and then true again. It does
 * nothing while the form is clean.
 */
export function useUnsavedChanges(isDirty: boolean): { release: () => void } {
  const { add, remove } = useContext(UnsavedChangesContext);
  const formRef = useRef<DirtyForm>({ released: false });
  const isDirtyRef = useRef(false);

  // A layout effect, so the guard switches in the same commit that shows the
  // edit or the save, with no gap for a refresh to slip through.
  useLayoutEffect(() => {
    const form = formRef.current;
    isDirtyRef.current = isDirty;
    if (!isDirty) {
      form.released = false;
      return;
    }
    if (form.released) return;
    add(form);
    return () => remove(form);
  }, [isDirty, add, remove]);

  const release = useCallback(() => {
    // Releasing a clean form would leave its next edits unguarded.
    if (!isDirtyRef.current) return;
    formRef.current.released = true;
    remove(formRef.current);
  }, [remove]);

  return { release };
}
