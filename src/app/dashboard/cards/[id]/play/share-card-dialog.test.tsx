// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ShareCardButton } from "./share-card-button";
import {
  loadShareFriends,
  shareCardCopy,
  type ShareCardCopyResult,
  type ShareFriendsResult,
} from "./share-actions";

// The real actions pull in server-only modules.
vi.mock("./share-actions", () => ({ loadShareFriends: vi.fn(), shareCardCopy: vi.fn() }));

const mockLoad = vi.mocked(loadShareFriends);
const mockShare = vi.mocked(shareCardCopy);

const FRIENDS = [
  { uid: "u-ada", displayName: "Ada", avatarUrl: null },
  { uid: "u-bo", displayName: "Bo", avatarUrl: null },
  { uid: "u-anon", displayName: null, avatarUrl: null },
];

function deferred<T>() {
  let resolve: (value: T) => void = () => {};
  let reject: (error: unknown) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function openDialog(hiddenSquareCount = 0) {
  render(
    <ShareCardButton cardId="card-1" cardName="Summer" hiddenSquareCount={hiddenSquareCount} />,
  );
  const trigger = screen.getByRole("button", { name: "Share a copy of Summer" });
  fireEvent.click(trigger);
  return trigger;
}

async function openWithFriends(hiddenSquareCount = 0) {
  const trigger = openDialog(hiddenSquareCount);
  await screen.findByRole("checkbox", { name: "Ada" });
  return trigger;
}

const sendButton = () => screen.getByRole("button", { name: /Send invitations?|Sending/ });
const pick = (name: string) => fireEvent.click(screen.getByRole("checkbox", { name }));
const escape = () => fireEvent.keyDown(document, { key: "Escape" });

describe("ShareCardDialog", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoad.mockResolvedValue({ ok: true, friends: FRIENDS });
    mockShare.mockResolvedValue({ ok: true });
  });

  it("loads friends only once the dialog opens", async () => {
    render(<ShareCardButton cardId="card-1" cardName="Summer" hiddenSquareCount={0} />);
    expect(mockLoad).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Share a copy of Summer" }));

    const dialog = screen.getByRole("dialog", { name: "Share a copy" });
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByRole("status")).toHaveTextContent("Loading your friends");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    await screen.findByRole("group", { name: "Who gets a copy?" });
    expect(mockLoad).toHaveBeenCalledTimes(1);
  });

  it.each([
    [FRIENDS, "3 friends to pick from"],
    [FRIENDS.slice(0, 1), "1 friend to pick from"],
    [[], "No friends here yet. Add some, then share the fun!"],
  ])("announces what loading found in the same status (%#)", async (friends, message) => {
    mockLoad.mockResolvedValue({ ok: true, friends });
    openDialog();
    const status = screen.getByRole("status");

    await waitFor(() => expect(status).toHaveTextContent(message));
    expect(screen.getByRole("status")).toBe(status);
    expect(screen.getAllByText(message)).toEqual([status]);
  });

  it.each<[string, () => Promise<ShareFriendsResult>, string]>([
    [
      "returns an error",
      () => Promise.resolve({ ok: false, error: "No friends for you." }),
      "No friends for you.",
    ],
    ["throws", () => Promise.reject(new Error("offline")), "Something went wrong"],
  ])("offers a retry when loading %s", async (_, failure, message) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mockLoad.mockImplementationOnce(failure);
    openDialog();
    const status = screen.getByRole("status");

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    // The alert speaks for itself; the status says nothing meanwhile.
    expect(status).toBeEmptyDOMElement();
    const retry = screen.getByRole("button", { name: "Try again" });
    retry.focus();
    fireEvent.click(retry);

    // The retry button goes away with the error, so focus moves to Cancel.
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    expect(screen.getByRole("status")).toBe(status);
    expect(status).toHaveTextContent("Loading your friends");
    expect(await screen.findByRole("checkbox", { name: "Ada" })).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mockLoad).toHaveBeenCalledTimes(2);
    consoleError.mockRestore();
  });

  it("points a user with no friends to the friends page", async () => {
    mockLoad.mockResolvedValue({ ok: true, friends: [] });
    openDialog(2);

    const link = await screen.findByRole("link", { name: "Find friends" });
    expect(link).toHaveAttribute("href", "/dashboard/friends");
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Send/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument();
  });

  it("sends the picked friends' uids", async () => {
    await openWithFriends();
    expect(screen.getByRole("checkbox", { name: "Mystery player" })).not.toBeChecked();
    expect(screen.getByText(/own shuffled copy/)).toBeInTheDocument();
    expect(sendButton()).toBeDisabled();
    expect(sendButton()).toHaveAccessibleName("Send invitation");

    pick("Ada");
    expect(sendButton()).toBeEnabled();
    expect(sendButton()).toHaveAccessibleName("Send invitation");
    pick("Bo");
    pick("Mystery player");
    expect(sendButton()).toHaveAccessibleName("Send invitations");
    pick("Bo");

    await act(async () => {
      fireEvent.click(sendButton());
    });

    expect(mockShare).toHaveBeenCalledTimes(1);
    expect(mockShare).toHaveBeenCalledWith("card-1", ["u-ada", "u-anon"]);
  });

  it("disables sending again once everyone is unpicked", async () => {
    await openWithFriends();
    pick("Ada");
    pick("Ada");

    expect(sendButton()).toBeDisabled();
  });

  it.each([
    [1, "1 square is hidden from friends, so it will be blank"],
    [3, "3 squares are hidden from friends, so they will be blank"],
  ])("warns before sending when %i squares are hidden", async (count, message) => {
    await openWithFriends(count);

    const notice = screen.getByText(new RegExp(message));
    expect(notice).toHaveTextContent("Your friends get a draft to fill in");
    pick("Ada");
    expect(sendButton()).toHaveAccessibleDescription(notice.textContent!);
  });

  it("says nothing about hidden squares when there are none", async () => {
    await openWithFriends(0);

    expect(screen.queryByText(/hidden/)).not.toBeInTheDocument();
    expect(sendButton()).not.toHaveAccessibleDescription();
  });

  it("can't be closed or sent twice while sending", async () => {
    const share = deferred<ShareCardCopyResult>();
    mockShare.mockReturnValue(share.promise);
    await openWithFriends();
    pick("Ada");
    const send = sendButton();
    send.focus();
    fireEvent.click(send);

    expect(send).toHaveAttribute("aria-disabled", "true");
    expect(send).toHaveAccessibleName(/Sending/);
    // Stays focusable, so focus isn't dropped to the page.
    expect(send).toHaveFocus();
    const cancel = screen.getByRole("button", { name: "Cancel" });
    expect(cancel).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(send);
    fireEvent.click(cancel);
    pick("Bo");
    vi.useFakeTimers();
    act(() => {
      escape();
      vi.advanceTimersByTime(150);
    });
    vi.useRealTimers();

    expect(screen.getByRole("dialog")).toHaveAttribute("data-state", "open");
    expect(screen.getByRole("checkbox", { name: "Bo" })).not.toBeChecked();
    expect(mockShare).toHaveBeenCalledTimes(1);
    await act(async () => share.resolve({ ok: true }));
  });

  it.each<[string, () => Promise<ShareCardCopyResult>, string]>([
    [
      "returns an error",
      () => Promise.resolve({ ok: false, error: "You can only share with friends." }),
      "You can only share with friends.",
    ],
    [
      "throws",
      () => Promise.reject(new Error("offline")),
      "Something went wrong sharing your card. Try again.",
    ],
  ])("keeps the picks when sending %s", async (_, failure, message) => {
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
    mockShare.mockImplementationOnce(failure);
    await openWithFriends();
    pick("Ada");

    fireEvent.click(sendButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("checkbox", { name: "Ada" })).toBeChecked();
    await waitFor(() => expect(sendButton()).toHaveFocus());
    // Only a refusal can mean the list is stale; a failed request doesn't.
    expect(mockLoad).toHaveBeenCalledTimes(message === "You can only share with friends." ? 2 : 1);
    expect(sendButton()).toBeEnabled();
    expect(sendButton()).not.toHaveAttribute("aria-disabled");

    pick("Bo");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    consoleError.mockRestore();
  });

  describe("after a refused share", () => {
    const REFUSAL = "You can only share with friends.";
    const [ada, bo, anon] = FRIENDS;

    /** Opens, picks, and sends into a refusal, with the reload left pending. */
    async function sendRefused(...names: string[]) {
      const reload = deferred<ShareFriendsResult>();
      mockShare.mockResolvedValue({ ok: false, error: REFUSAL });
      await openWithFriends();
      mockLoad.mockReturnValue(reload.promise);
      names.forEach(pick);
      sendButton().focus();
      fireEvent.click(sendButton());
      await screen.findByRole("alert");
      await waitFor(() => expect(mockLoad).toHaveBeenCalledTimes(2));
      return reload;
    }

    it("reloads friends behind the list and drops picks that are gone", async () => {
      const reload = await sendRefused("Ada", "Bo");

      // Still reloading: nothing has moved.
      expect(screen.getByRole("checkbox", { name: "Bo" })).toBeChecked();
      expect(screen.getByRole("status")).toHaveTextContent("3 friends to pick from");
      await waitFor(() => expect(sendButton()).toHaveFocus());

      await act(async () => reload.resolve({ ok: true, friends: [ada, anon] }));

      expect(screen.queryByRole("checkbox", { name: "Bo" })).not.toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: "Ada" })).toBeChecked();
      expect(screen.getByRole("status")).toHaveTextContent("2 friends to pick from");
      expect(screen.getByRole("alert")).toHaveTextContent(REFUSAL);
      expect(sendButton()).toHaveFocus();
      expect(sendButton()).toHaveAccessibleName("Send invitation");

      await act(async () => {
        fireEvent.click(sendButton());
      });
      expect(mockShare).toHaveBeenLastCalledWith("card-1", ["u-ada"]);
    });

    it.each([
      ["no pick is left", [ada, anon]],
      ["no friend is left", []],
    ])("moves focus to Cancel when %s", async (_, friends) => {
      const reload = await sendRefused("Bo");
      await waitFor(() => expect(sendButton()).toHaveFocus());

      await act(async () => reload.resolve({ ok: true, friends }));

      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
      expect(screen.getByRole("alert")).toHaveTextContent(REFUSAL);
    });

    it("moves focus to Cancel when the focused friend is gone", async () => {
      const reload = await sendRefused("Ada");
      await waitFor(() => expect(sendButton()).toHaveFocus());
      screen.getByRole("checkbox", { name: "Bo" }).focus();

      await act(async () => reload.resolve({ ok: true, friends: [ada] }));

      expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
    });

    it.each<[string, (reload: ReturnType<typeof deferred<ShareFriendsResult>>) => void]>([
      ["returns an error", (reload) => reload.resolve({ ok: false, error: "Nope." })],
      ["throws", (reload) => reload.reject(new Error("offline"))],
    ])("keeps the current list when the reload %s", async (_, fail) => {
      const consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
      const reload = await sendRefused("Bo");

      await act(async () => fail(reload));

      expect(screen.getByRole("checkbox", { name: bo.displayName! })).toBeChecked();
      expect(screen.getAllByRole("checkbox")).toHaveLength(3);
      expect(screen.getByRole("alert")).toHaveTextContent(REFUSAL);
      expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
      consoleError.mockRestore();
    });
  });

  it.each([
    [["Ada"], "Invitation sent!"],
    [["Ada", "Bo"], "Invitations sent!"],
  ])("confirms after sending to %j, then closes back to the share button", async (names, text) => {
    const trigger = await openWithFriends();
    names.forEach(pick);
    fireEvent.click(sendButton());

    const confirmation = await screen.findByText(text, { exact: false });
    await waitFor(() => expect(confirmation.closest("[tabindex]")).toHaveFocus());
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.getByRole("dialog", { name: "Share a copy" })).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });

  it("starts fresh when reopened", async () => {
    const trigger = await openWithFriends();
    pick("Ada");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();

    fireEvent.click(trigger);

    expect(await screen.findByRole("checkbox", { name: "Ada" })).not.toBeChecked();
    expect(mockShare).not.toHaveBeenCalled();
  });
});
