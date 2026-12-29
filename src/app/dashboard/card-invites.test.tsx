// @vitest-environment jsdom
import { Component, type ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CardInvite } from "@/lib/firestore/card-sharing";
import { CardInvites, InviteGoneNotice } from "./card-invites";
import {
  acceptCardInvite,
  declineCardInvite,
  type DeclineInviteResult,
  type InviteActionResult,
} from "./invite-actions";

vi.mock("next/navigation", () => ({
  // Like the real one: rethrows Next's own control-flow errors, ignores the rest.
  unstable_rethrow: vi.fn((error: unknown) => {
    const digest = (error as { digest?: unknown } | null)?.digest;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT")) throw error;
  }),
}));
// The real actions pull in server-only modules.
vi.mock("./invite-actions", () => ({ acceptCardInvite: vi.fn(), declineCardInvite: vi.fn() }));

const mockAccept = vi.mocked(acceptCardInvite);
const mockDecline = vi.mocked(declineCardInvite);

const summer: CardInvite = {
  cardId: "card-1",
  cardName: "Summer",
  gridSize: 3,
  sender: { uid: "u-ada", displayName: "Ada", avatarUrl: null },
};
const winter: CardInvite = {
  cardId: "card-2",
  cardName: "Winter",
  gridSize: 5,
  sender: { uid: "u-anon", displayName: null, avatarUrl: null },
};

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  const promise = new Promise<T>((res) => (resolve = res));
  return { promise, resolve };
}

/** Stands in for Next's RedirectBoundary: records whatever reaches it. */
class CatchBoundary extends Component<
  { onError: (error: unknown) => void; children: ReactNode },
  { caught: boolean }
> {
  state = { caught: false };
  static getDerivedStateFromError() {
    return { caught: true };
  }
  componentDidCatch(error: unknown) {
    this.props.onError(error);
  }
  render() {
    return this.state.caught ? <p>Caught by the boundary</p> : this.props.children;
  }
}

const addButton = (name: string) =>
  screen.getByRole("button", { name: `Add to my cards: ${name}` });
const declineButton = (name: string) => screen.getByRole("button", { name: `No thanks: ${name}` });

describe("CardInvites", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAccept.mockResolvedValue(undefined);
    mockDecline.mockResolvedValue({ ok: true });
  });

  it("renders nothing without invitations", () => {
    const { container } = render(<CardInvites invites={[]} />);

    expect(container).toBeEmptyDOMElement();
  });

  it("shows who sent each card and how big it is", () => {
    render(<CardInvites invites={[summer, winter]} />);

    expect(screen.getByRole("region", { name: "Invitations" })).toBeInTheDocument();
    const [first, second] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("Ada");
    expect(first).toHaveTextContent("Summer");
    expect(first).toHaveTextContent("3×3");
    expect(second).toHaveTextContent("Mystery player");
    expect(second).toHaveTextContent("Winter");
    expect(second).toHaveTextContent("5×5");
    expect(addButton("Summer")).toHaveTextContent("Add to my cards");
    expect(declineButton("Winter")).toHaveTextContent("No thanks");
  });

  it("accepts an invitation, loading only the chosen button", async () => {
    const accept = deferred<InviteActionResult>();
    mockAccept.mockReturnValue(accept.promise);
    render(<CardInvites invites={[summer, winter]} />);
    const add = addButton("Summer");
    add.focus();

    fireEvent.click(add);

    expect(mockAccept).toHaveBeenCalledWith("card-1");
    expect(add).toHaveAttribute("aria-disabled", "true");
    expect(add).toHaveFocus();
    expect(add.querySelector("svg")).not.toBeNull();
    expect(declineButton("Summer")).toHaveAttribute("aria-disabled", "true");
    expect(declineButton("Summer").querySelector("svg")).toBeNull();
    expect(addButton("Winter")).not.toHaveAttribute("aria-disabled");

    fireEvent.click(add);
    fireEvent.click(declineButton("Summer"));
    expect(mockAccept).toHaveBeenCalledTimes(1);
    expect(mockDecline).not.toHaveBeenCalled();
    await act(async () => accept.resolve(undefined));
  });

  it("declines one of several, confirms it and takes focus", async () => {
    const decline = deferred<DeclineInviteResult>();
    mockDecline.mockReturnValue(decline.promise);
    render(<CardInvites invites={[summer, winter]} />);

    fireEvent.click(declineButton("Summer"));
    expect(mockDecline).toHaveBeenCalledWith("card-1");
    expect(declineButton("Summer").querySelector("svg")).not.toBeNull();
    expect(addButton("Summer").querySelector("svg")).toBeNull();
    expect(addButton("Summer")).toHaveAttribute("aria-disabled", "true");

    await act(async () => decline.resolve({ ok: true }));

    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("Invitation to Summer declined.");
    expect(status).toHaveFocus();
    expect(screen.queryByRole("button", { name: /Summer/ })).not.toBeInTheDocument();
    expect(addButton("Winter")).toBeInTheDocument();
  });

  it("still confirms after the last invitation is declined and the page refreshes", async () => {
    const { rerender } = render(<CardInvites invites={[summer]} />);

    await act(async () => {
      fireEvent.click(declineButton("Summer"));
    });
    rerender(<CardInvites invites={[]} />);

    expect(screen.getByRole("status")).toHaveTextContent("Invitation to Summer declined.");
    expect(screen.getByRole("status")).toHaveFocus();
    expect(screen.queryByRole("heading", { name: "Invitations" })).not.toBeInTheDocument();
  });

  it("shows a card again when it is shared again", async () => {
    const { rerender } = render(<CardInvites invites={[summer]} />);
    await act(async () => {
      fireEvent.click(declineButton("Summer"));
    });
    rerender(<CardInvites invites={[]} />);

    rerender(<CardInvites invites={[{ ...summer }]} />);

    expect(addButton("Summer")).toBeInTheDocument();
  });

  it.each([
    ["accepting", addButton, mockAccept, "Something went wrong adding this card. Try again."],
    [
      "declining",
      declineButton,
      mockDecline,
      "Something went wrong declining the invitation. Try again.",
    ],
  ])("shows the error from %s and lets the user retry", async (_, button, action, message) => {
    action.mockResolvedValueOnce({ ok: false, error: message });
    render(<CardInvites invites={[summer, winter]} />);
    button("Summer").focus();

    await act(async () => {
      fireEvent.click(button("Summer"));
    });

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(screen.getAllByRole("listitem")[0]).toContainElement(screen.getByRole("alert"));
    expect(button("Summer")).toHaveFocus();
    expect(button("Summer")).not.toHaveAttribute("aria-disabled");

    await act(async () => {
      fireEvent.click(button("Summer"));
    });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(action).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["accepting", addButton, mockAccept, "Something went wrong adding this card. Try again."],
    [
      "declining",
      declineButton,
      mockDecline,
      "Something went wrong declining the invitation. Try again.",
    ],
  ])("shows an error when %s throws", async (_, button, action, message) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    action.mockRejectedValueOnce(new Error("offline"));
    render(<CardInvites invites={[summer]} />);

    await act(async () => {
      fireEvent.click(button("Summer"));
    });

    expect(screen.getByRole("alert")).toHaveTextContent(message);
    expect(button("Summer")).not.toHaveAttribute("aria-disabled");
    expect(consoleError).toHaveBeenCalled();
    consoleError.mockRestore();
  });

  it("keeps the error, with focus, when the invitation turns out to be gone", async () => {
    const accept = deferred<InviteActionResult>();
    mockAccept.mockReturnValue(accept.promise);
    const { rerender } = render(<CardInvites invites={[summer]} />);
    fireEvent.click(addButton("Summer"));

    // The action revalidates the dashboard, so the tile goes as the error arrives.
    rerender(<CardInvites invites={[]} />);
    await act(async () =>
      accept.resolve({ ok: false, error: "This invitation is no longer available." }),
    );

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent("This invitation is no longer available.");
    expect(alert).toHaveFocus();
  });

  it("hands the accept redirect to Next instead of showing an error", async () => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = Object.assign(new Error("NEXT_REDIRECT"), {
      digest: "NEXT_REDIRECT;replace;/dashboard/cards/new-card/play;303;",
    });
    mockAccept.mockRejectedValue(error);
    const onError = vi.fn();
    render(
      <CatchBoundary onError={onError}>
        <CardInvites invites={[summer]} />
      </CatchBoundary>,
    );

    fireEvent.click(addButton("Summer"));

    await waitFor(() => expect(onError).toHaveBeenCalledWith(error));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    consoleError.mockRestore();
  });
});

describe("InviteGoneNotice", () => {
  it("announces that the card is gone and takes focus", () => {
    render(<InviteGoneNotice className="notice" />);

    expect(screen.getByRole("status")).toHaveTextContent("That card isn't available any more.");
    expect(screen.getByRole("status")).toHaveFocus();
  });
});
