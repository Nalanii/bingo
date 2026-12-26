// @vitest-environment jsdom
import { renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useLeaveGuard, useUnsavedChanges } from "./use-unsaved-changes";

describe("without a provider", () => {
  it("is never dirty and leaves at once", () => {
    const { result } = renderHook(() => ({
      form: useUnsavedChanges(true),
      guard: useLeaveGuard(),
    }));
    const proceed = vi.fn();

    expect(result.current.guard.isDirty()).toBe(false);
    result.current.guard.confirmLeave(proceed);

    expect(proceed).toHaveBeenCalledTimes(1);
    expect(() => result.current.form.release()).not.toThrow();
  });
});
