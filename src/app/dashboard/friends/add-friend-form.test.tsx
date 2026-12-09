// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AddFriendForm } from "./add-friend-form";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));

function codeField() {
  return screen.getByLabelText(/got a friend/i) as HTMLInputElement;
}

/** Sets the field's raw value with the caret at `caret`, then fires input. */
function typeAt(input: HTMLInputElement, value: string, caret: number) {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  setValue.call(input, value);
  input.setSelectionRange(caret, caret);
  fireEvent.input(input);
}

describe("AddFriendForm", () => {
  beforeEach(() => {
    push.mockClear();
  });

  it("masks typed and pasted codes as ABCD-2345", () => {
    render(<AddFriendForm />);
    const input = codeField();

    fireEvent.change(input, { target: { value: "abcd" } });
    expect(input.value).toBe("ABCD");
    fireEvent.change(input, { target: { value: "abcde" } });
    expect(input.value).toBe("ABCD-E");
    fireEvent.change(input, { target: { value: " abcd 2345 " } });
    expect(input.value).toBe("ABCD-2345");
    fireEvent.change(input, { target: { value: "ABCD-23456789" } });
    expect(input.value).toBe("ABCD-2345");
  });

  it("keeps the caret in place when editing mid-code", () => {
    render(<AddFriendForm />);
    const input = codeField();
    fireEvent.change(input, { target: { value: "ABCD-2345" } });

    typeAt(input, "ABxCD-2345", 3);

    expect(input.value).toBe("ABXC-D234");
    expect(input.selectionStart).toBe(3);
  });

  it("sends a masked code to the confirm page", () => {
    render(<AddFriendForm />);
    fireEvent.change(codeField(), { target: { value: "abcd 2345" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));

    expect(push).toHaveBeenCalledWith("/dashboard/friends/add/ABCD2345");
  });

  it("still rejects a code with an ambiguous character", () => {
    render(<AddFriendForm />);
    fireEvent.change(codeField(), { target: { value: "abcdo123" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));

    expect(codeField().value).toBe("ABCD-O123");
    expect(screen.getByRole("alert")).toHaveTextContent("Friend codes are 8 letters and numbers");
    expect(push).not.toHaveBeenCalled();
  });
});
