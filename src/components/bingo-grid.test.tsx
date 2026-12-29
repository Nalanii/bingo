// @vitest-environment jsdom
import type * as React from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Square } from "@/lib/firestore/cards";
import {
  decrementSquareProgress,
  getSquareCompletionHistory,
  logSquareCompletion,
  undoSquareCompletion,
  type CompletionHistoryEntry,
} from "@/app/dashboard/cards/[id]/play/actions";
import { getFriendSquareCompletionHistory } from "@/app/dashboard/friends/[uid]/cards/[cardId]/actions";
import { BingoGrid } from "./bingo-grid";

vi.mock("@/app/dashboard/cards/[id]/play/actions", () => ({
  decrementSquareProgress: vi.fn(),
  getSquareCompletionHistory: vi.fn(),
  logSquareCompletion: vi.fn(),
  removeSquareCompletionPhoto: vi.fn(),
  undoSquareCompletion: vi.fn(),
  updateSquareCompletionDate: vi.fn(),
  updateSquareCompletionNote: vi.fn(),
  uploadSquareCompletionPhoto: vi.fn(),
}));

vi.mock("@/app/dashboard/friends/[uid]/cards/[cardId]/actions", () => ({
  getFriendSquareCompletionHistory: vi.fn(),
}));

// The confetti itself is covered by bingo-celebration.test.tsx; here it only
// needs to show whether (and which) celebration fired.
vi.mock("@/components/bingo-celebration", () => ({
  BingoCelebration: ({ variant = "line" }: { variant?: string }) => (
    <div data-testid="celebration" data-variant={variant} />
  ),
}));

const mockGetHistory = vi.mocked(getSquareCompletionHistory);
const mockLog = vi.mocked(logSquareCompletion);
const mockUndo = vi.mocked(undoSquareCompletion);
const mockDecrement = vi.mocked(decrementSquareProgress);
const mockFriendHistory = vi.mocked(getFriendSquareCompletionHistory);

const cardId = "card-1";
const friendUid = "friend-1";

function makeSquare(
  id: string,
  position: number,
  label: string,
  kind: Square["kind"] = "CHECK",
): Square {
  return { id, position, label, kind, goal: kind === "COUNTER" ? 3 : 1, isFreeSpace: false };
}

// 2×2: row 1 is [check, counter], row 2 is [swim, bake].
const squares: Square[] = [
  makeSquare("sq-check", 0, "Read a book"),
  makeSquare("sq-count", 1, "Run 3 times", "COUNTER"),
  makeSquare("sq-swim", 2, "Go swimming"),
  makeSquare("sq-bake", 3, "Bake bread"),
];

const dec1 = new Date(2026, 11, 1, 12).toISOString();
const nov20 = new Date(2026, 10, 20).toISOString();

function renderGrid(
  props: Partial<{
    completed: string[];
    counts: Record<string, number>;
    dates: Record<string, string>;
    readOnly: boolean;
    friendUid: string;
  }> = {},
) {
  render(
    <BingoGrid
      cardId={cardId}
      friendUid={props.friendUid}
      gridSize={2}
      squares={squares}
      initialCompletedSquareIds={props.completed ?? []}
      initialCounts={props.counts ?? {}}
      initialLatestCompletionDates={props.dates ?? {}}
      readOnly={props.readOnly}
    />,
  );
}

function checkButton(label: string) {
  return screen.getByRole("button", { name: new RegExp(`: ${label} — `) });
}

function loggedEntry(completedAt: string | null): CompletionHistoryEntry {
  return { id: "entry-new", completedAt };
}

function decreaseButton() {
  return screen.getByRole("button", { name: /Decrease progress on Run 3 times/ });
}

/** Taps a counter's −, waits for its confirm, then accepts it. */
async function confirmDecrement() {
  fireEvent.click(decreaseButton());
  const dialog = await screen.findByRole("alertdialog", {
    name: "Remove latest entry for Run 3 times?",
  });
  fireEvent.click(within(dialog).getByRole("button", { name: "Remove" }));
}

describe("BingoGrid", () => {
  beforeAll(() => {
    // jsdom has no ResizeObserver; the cells only use it to detect label truncation.
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  beforeEach(() => {
    mockGetHistory.mockReset();
    mockLog.mockReset();
    mockUndo.mockReset();
    mockDecrement.mockReset();
    mockFriendHistory.mockReset();
  });

  it("shows completion state with only view buttons when read-only", () => {
    renderGrid({
      readOnly: true,
      completed: ["sq-check"],
      counts: { "sq-count": 2 },
      dates: { "sq-check": dec1, "sq-count": nov20 },
    });

    // A body button for each goal plus two completion date shortcuts.
    expect(screen.getAllByRole("button")).toHaveLength(6);
    expect(screen.queryByRole("button", { name: /progress on/ })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /not completed yet/ })).toHaveLength(2);
    expect(screen.getByText("2/3", { exact: false })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Completed: December 1, 2026" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Last completed: November 20, 2026" }),
    ).toBeInTheDocument();
  });

  describe("read-only history", () => {
    const friendEntries = [{ id: "entry-1", completedAt: dec1, note: "Loved it" }];

    beforeEach(() => {
      mockFriendHistory.mockResolvedValue({ ok: true, entries: friendEntries });
    });

    it("opens the read-only history from the Completed: button of a check square", async () => {
      renderGrid({
        readOnly: true,
        friendUid,
        completed: ["sq-check"],
        dates: { "sq-check": dec1 },
      });

      fireEvent.click(screen.getByRole("button", { name: "Completed: December 1, 2026" }));

      const dialog = screen.getByRole("dialog", { name: "Completion history for Read a book" });
      expect(await within(dialog).findByText("Loved it")).toBeInTheDocument();
      expect(mockFriendHistory).toHaveBeenCalledWith(friendUid, cardId, "sq-check");
      expect(mockGetHistory).not.toHaveBeenCalled();
      expect(screen.queryByRole("button", { name: "Undo completion" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Replace photo|Remove photo/ })).toBeNull();
    });

    it("opens the read-only history when the completed check square itself is tapped", async () => {
      renderGrid({
        readOnly: true,
        friendUid,
        completed: ["sq-check"],
        dates: { "sq-check": dec1 },
      });

      const square = screen.getByRole("button", {
        name: "Row 1 of 2, column 1 of 2: Read a book — completed, tap to view",
      });
      expect(square).not.toHaveAttribute("aria-pressed");
      fireEvent.click(square);

      expect(
        screen.getByRole("dialog", { name: "Completion history for Read a book" }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(mockFriendHistory).toHaveBeenCalledWith(friendUid, cardId, "sq-check"),
      );
    });

    it("opens the read-only history from a counter's Last completed: button", async () => {
      renderGrid({
        readOnly: true,
        friendUid,
        counts: { "sq-count": 2 },
        dates: { "sq-count": nov20 },
      });

      expect(screen.queryByRole("button", { name: /progress on/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Last completed: November 20, 2026" }));

      expect(
        screen.getByRole("dialog", { name: "Completion history for Run 3 times" }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(mockFriendHistory).toHaveBeenCalledWith(friendUid, cardId, "sq-count"),
      );
      expect(mockGetHistory).not.toHaveBeenCalled();
    });

    it("shows no history button on a counter with no progress", () => {
      renderGrid({ readOnly: true, friendUid });

      expect(screen.queryByRole("button", { name: /Last completed/ })).not.toBeInTheDocument();
    });

    it("opens the read-only history when a counter with progress is tapped", async () => {
      renderGrid({
        readOnly: true,
        friendUid,
        counts: { "sq-count": 2 },
        dates: { "sq-count": nov20 },
      });

      fireEvent.click(
        screen.getByRole("button", {
          name: "Row 1 of 2, column 2 of 2: Run 3 times — 2/3, tap to view",
        }),
      );

      expect(
        screen.getByRole("dialog", { name: "Completion history for Run 3 times" }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(mockFriendHistory).toHaveBeenCalledWith(friendUid, cardId, "sq-count"),
      );
    });

    it.each([
      ["Read a book", "sq-check", "not completed yet"],
      ["Run 3 times", "sq-count", "0/3"],
    ])("reveals the full label and empty history for %s", async (label, id, status) => {
      mockFriendHistory.mockResolvedValue({ ok: true, entries: [] });
      renderGrid({ readOnly: true, friendUid });

      const square = checkButton(label);
      expect(square).toHaveAccessibleName(expect.stringContaining(status));
      fireEvent.click(square);

      const dialog = screen.getByRole("dialog", { name: `Completion history for ${label}` });
      expect(within(dialog).getByText(label, { exact: true })).toBeVisible();
      expect(await within(dialog).findByText("No completions logged yet.")).toBeVisible();
      expect(mockFriendHistory).toHaveBeenCalledWith(friendUid, cardId, id);
      expect(mockGetHistory).not.toHaveBeenCalled();
      expect(mockLog).not.toHaveBeenCalled();
      expect(mockUndo).not.toHaveBeenCalled();
    });

    it("gives the owner's counter no tap-to-view button", () => {
      renderGrid({ counts: { "sq-count": 2 }, dates: { "sq-count": nov20 } });

      expect(
        screen.queryByRole("button", { name: /Run 3 times — 2\/3, tap to view/ }),
      ).not.toBeInTheDocument();
    });

    it("opens nothing without a friendUid", () => {
      renderGrid({ readOnly: true, completed: ["sq-check"], dates: { "sq-check": dec1 } });

      fireEvent.click(screen.getByRole("button", { name: "Completed: December 1, 2026" }));

      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(mockFriendHistory).not.toHaveBeenCalled();
      expect(mockGetHistory).not.toHaveBeenCalled();
    });

    it.each([
      ["the square", { name: /completed, tap to view$/ }],
      ["the Completed: button", { name: "Completed: December 1, 2026" }],
    ])("returns focus to %s after Escape closes the history", async (_label, query) => {
      renderGrid({
        readOnly: true,
        friendUid,
        completed: ["sq-check"],
        dates: { "sq-check": dec1 },
      });

      const opener = screen.getByRole("button", query);
      opener.focus();
      fireEvent.click(opener);
      await screen.findByRole("dialog");

      fireEvent.keyDown(document, { key: "Escape" });

      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      await waitFor(() => expect(opener).toHaveFocus());
    });
  });

  it("keeps the editable history modal for the owner", async () => {
    mockGetHistory.mockResolvedValue({ ok: true, entries: [{ id: "entry-1", completedAt: dec1 }] });
    renderGrid({ completed: ["sq-check"], dates: { "sq-check": dec1 } });

    fireEvent.click(screen.getByRole("button", { name: "Completed: December 1, 2026" }));

    expect(screen.getByRole("button", { name: "Undo completion" })).toBeInTheDocument();
    await waitFor(() => expect(mockGetHistory).toHaveBeenCalledWith(cardId, "sq-check"));
    expect(mockFriendHistory).not.toHaveBeenCalled();
  });

  it("opens the log form when an incomplete check square is tapped, without logging", () => {
    renderGrid();

    fireEvent.click(checkButton("Read a book"));

    expect(
      screen.getByRole("dialog", { name: "Log completion for Read a book" }),
    ).toBeInTheDocument();
    expect(mockLog).not.toHaveBeenCalled();
    expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "false");
    expect(checkButton("Read a book")).toHaveAccessibleName(/not completed, tap to log$/);
  });

  it("marks the square done after the form logs it", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(dec1) });
    renderGrid();

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    await waitFor(() => expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "true"));
    expect(mockLog).toHaveBeenCalledWith(cardId, "sq-check", expect.any(FormData));
    expect(checkButton("Read a book")).toHaveAccessibleName(/completed, tap to view$/);
    expect(screen.getByRole("button", { name: "Completed: December 1, 2026" })).toBeInTheDocument();
  });

  it("counter plus opens the form and counts up only after Add", async () => {
    let resolveLog: (value: Awaited<ReturnType<typeof logSquareCompletion>>) => void = () => {};
    mockLog.mockReturnValue(new Promise((resolve) => (resolveLog = resolve)));
    renderGrid();

    fireEvent.click(screen.getByRole("button", { name: /Increase progress on Run 3 times/ }));
    expect(
      screen.getByRole("dialog", { name: "Log completion for Run 3 times" }),
    ).toBeInTheDocument();
    expect(screen.getByText("0/3")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));
    expect(mockLog).toHaveBeenCalledWith(cardId, "sq-count", expect.any(FormData));
    expect(screen.getByText("0/3")).toBeInTheDocument();

    resolveLog({ ok: true, entry: loggedEntry(dec1) });
    expect(await screen.findByText("1/3")).toBeInTheDocument();
  });

  it("keeps the newer footer date when a backdated entry is logged", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(nov20) });
    renderGrid({ counts: { "sq-count": 1 }, dates: { "sq-count": dec1 } });

    fireEvent.click(screen.getByRole("button", { name: /Increase progress on Run 3 times/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    expect(await screen.findByText("2/3")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Last completed: December 1, 2026" }),
    ).toBeInTheDocument();
  });

  it("shows an icon-only history button for a completed check square with no date", () => {
    renderGrid({ completed: ["sq-check"] });

    const button = screen.getByRole("button", { name: "Completed, no date" });
    expect(button).toBeInTheDocument();
    expect(button).toHaveTextContent("");
    expect(screen.queryByText(/Invalid Date|\b20\d\d\b/)).not.toBeInTheDocument();
  });

  it("shows the no-date history button for an undated entry logged on a check square", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(null) });
    renderGrid();

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    expect(await screen.findByRole("button", { name: "Completed, no date" })).toBeInTheDocument();
  });

  it("keeps the dated footer date when an undated entry is logged on a counter", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(null) });
    renderGrid({ counts: { "sq-count": 1 }, dates: { "sq-count": dec1 } });

    fireEvent.click(screen.getByRole("button", { name: /Increase progress on Run 3 times/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    expect(await screen.findByText("2/3")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Last completed: December 1, 2026" }),
    ).toBeInTheDocument();
  });

  it("shows the newest dated entry for a counter with mixed entries", async () => {
    mockDecrement.mockResolvedValue({ ok: true, count: 2 });
    mockGetHistory.mockResolvedValue({
      ok: true,
      entries: [
        { id: "entry-undated", completedAt: null, loggedAt: new Date(2026, 11, 5).toISOString() },
        { id: "entry-nov", completedAt: nov20 },
        { id: "entry-old", completedAt: new Date(2026, 9, 1).toISOString() },
      ],
    });
    renderGrid({ counts: { "sq-count": 3 }, dates: { "sq-count": dec1 } });

    await confirmDecrement();

    expect(
      await screen.findByRole("button", { name: "Last completed: November 20, 2026" }),
    ).toBeInTheDocument();
  });

  it("falls back to the no-date button when a counter's remaining entries are all undated", async () => {
    mockDecrement.mockResolvedValue({ ok: true, count: 1 });
    mockGetHistory.mockResolvedValue({
      ok: true,
      entries: [{ id: "entry-undated", completedAt: null }],
    });
    renderGrid({ counts: { "sq-count": 2 }, dates: { "sq-count": dec1 } });

    await confirmDecrement();

    expect(
      await screen.findByRole("button", { name: "Last completed, no date" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Last completed:/ })).not.toBeInTheDocument();
  });

  describe("counter minus confirm", () => {
    const removalDialogName = "Remove latest entry for Run 3 times?";

    it("asks first, naming the entry's date, and removes nothing until confirmed", async () => {
      mockGetHistory.mockResolvedValue({
        ok: true,
        entries: [
          { id: "entry-nov", completedAt: nov20 },
          { id: "entry-dec", completedAt: dec1 },
        ],
      });
      renderGrid({ counts: { "sq-count": 2 }, dates: { "sq-count": dec1 } });

      fireEvent.click(decreaseButton());

      const dialog = await screen.findByRole("alertdialog", { name: removalDialogName });
      expect(dialog).toHaveTextContent(
        "Remove your latest entry for Run 3 times (December 1, 2026)? Its note and photo will be deleted too. This can't be undone.",
      );
      expect(mockDecrement).not.toHaveBeenCalled();
      expect(screen.getByText("2/3")).toBeInTheDocument();
    });

    it("removes the entry and updates the count and date once confirmed", async () => {
      mockGetHistory.mockResolvedValueOnce({
        ok: true,
        entries: [
          { id: "entry-nov", completedAt: nov20 },
          { id: "entry-dec", completedAt: dec1 },
        ],
      });
      mockGetHistory.mockResolvedValueOnce({
        ok: true,
        entries: [{ id: "entry-nov", completedAt: nov20 }],
      });
      mockDecrement.mockResolvedValue({ ok: true, count: 1 });
      renderGrid({ counts: { "sq-count": 2 }, dates: { "sq-count": dec1 } });

      await confirmDecrement();

      expect(await screen.findByText("1/3")).toBeInTheDocument();
      expect(mockDecrement).toHaveBeenCalledTimes(1);
      expect(mockDecrement).toHaveBeenCalledWith(cardId, "sq-count");
      expect(
        await screen.findByRole("button", { name: "Last completed: November 20, 2026" }),
      ).toBeInTheDocument();
      await waitFor(() =>
        expect(screen.queryByRole("alertdialog", { name: removalDialogName })).toBeNull(),
      );
    });

    it("leaves the count alone when cancelled, and returns focus to −", async () => {
      mockGetHistory.mockResolvedValue({
        ok: true,
        entries: [{ id: "entry-1", completedAt: dec1 }],
      });
      renderGrid({ counts: { "sq-count": 1 }, dates: { "sq-count": dec1 } });

      decreaseButton().focus();
      fireEvent.click(decreaseButton());
      const dialog = await screen.findByRole("alertdialog", { name: removalDialogName });
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));

      await waitFor(() =>
        expect(screen.queryByRole("alertdialog", { name: removalDialogName })).toBeNull(),
      );
      expect(mockDecrement).not.toHaveBeenCalled();
      expect(screen.getByText("1/3")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Last completed: December 1, 2026" }),
      ).toBeInTheDocument();
      await waitFor(() => expect(decreaseButton()).toHaveFocus());
    });

    it("leaves the count alone when dismissed with Escape", async () => {
      mockGetHistory.mockResolvedValue({
        ok: true,
        entries: [{ id: "entry-1", completedAt: dec1 }],
      });
      renderGrid({ counts: { "sq-count": 1 }, dates: { "sq-count": dec1 } });

      fireEvent.click(decreaseButton());
      await screen.findByRole("alertdialog", { name: removalDialogName });
      fireEvent.keyDown(document, { key: "Escape" });

      await waitFor(() =>
        expect(screen.queryByRole("alertdialog", { name: removalDialogName })).toBeNull(),
      );
      expect(mockDecrement).not.toHaveBeenCalled();
      expect(screen.getByText("1/3")).toBeInTheDocument();
    });

    it("names an undated entry that was logged after the newest dated one", async () => {
      mockGetHistory.mockResolvedValue({
        ok: true,
        entries: [
          { id: "entry-dec", completedAt: dec1 },
          { id: "entry-undated", completedAt: null, loggedAt: new Date(2026, 11, 5).toISOString() },
        ],
      });
      renderGrid({ counts: { "sq-count": 2 }, dates: { "sq-count": dec1 } });

      fireEvent.click(decreaseButton());

      const dialog = await screen.findByRole("alertdialog", { name: removalDialogName });
      expect(dialog).toHaveTextContent("Remove your latest entry for Run 3 times (undated)?");
    });

    it("still asks, without naming the entry, when the history can't be read", async () => {
      mockGetHistory.mockResolvedValue({ ok: false, error: "Nope." });
      mockDecrement.mockResolvedValue({ ok: true, count: 0 });
      renderGrid({ counts: { "sq-count": 1 }, dates: { "sq-count": dec1 } });

      fireEvent.click(decreaseButton());

      const dialog = await screen.findByRole("alertdialog", { name: removalDialogName });
      expect(dialog).toHaveTextContent("Remove your latest entry for Run 3 times? Its note");
      expect(mockDecrement).not.toHaveBeenCalled();
    });
  });

  it("tapping a completed check square opens its history with Undo", async () => {
    mockGetHistory.mockResolvedValue({ ok: true, entries: [{ id: "entry-1", completedAt: dec1 }] });
    renderGrid({ completed: ["sq-check"], dates: { "sq-check": dec1 } });

    fireEvent.click(checkButton("Read a book"));

    const dialog = screen.getByRole("dialog", { name: "Completion history for Read a book" });
    expect(dialog).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Undo completion" })).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: /Log completion/ })).not.toBeInTheDocument();
    await waitFor(() => expect(mockGetHistory).toHaveBeenCalledWith(cardId, "sq-check"));
  });

  it("undoes a completed check square once confirmed and clears its date", async () => {
    mockGetHistory.mockResolvedValue({ ok: true, entries: [{ id: "entry-1", completedAt: dec1 }] });
    mockUndo.mockResolvedValue({ ok: true });
    renderGrid({ completed: ["sq-check"], dates: { "sq-check": dec1 } });

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    await waitFor(() =>
      expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "false"),
    );
    expect(mockUndo).toHaveBeenCalledWith(cardId, "sq-check");
    expect(screen.queryByRole("dialog", { name: /Completion history/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Completed:/ })).not.toBeInTheDocument();
  });

  it("keeps the square done and shows the error when undo fails", async () => {
    mockGetHistory.mockResolvedValue({ ok: true, entries: [{ id: "entry-1", completedAt: dec1 }] });
    mockUndo.mockResolvedValue({ ok: false, error: "Something went wrong. Try again." });
    renderGrid({ completed: ["sq-check"], dates: { "sq-check": dec1 } });

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Undo completion" }));
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));

    expect(await screen.findByText("Something went wrong. Try again.")).toBeInTheDocument();
    expect(checkButton("Read a book")).toHaveAttribute("aria-pressed", "true");
  });

  it("celebrates a bingo when a logged completion finishes a line", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(dec1) });
    renderGrid({ completed: ["sq-swim"] });
    expect(screen.queryByTestId("celebration")).not.toBeInTheDocument();

    fireEvent.click(checkButton("Read a book"));
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    const celebration = await screen.findByTestId("celebration");
    expect(celebration).toHaveAttribute("data-variant", "line");
  });

  it("celebrates a blackout when a logged completion fills the card", async () => {
    mockLog.mockResolvedValue({ ok: true, entry: loggedEntry(dec1) });
    renderGrid({ completed: ["sq-check", "sq-swim", "sq-bake"], counts: { "sq-count": 2 } });

    fireEvent.click(screen.getByRole("button", { name: /Increase progress on Run 3 times/ }));
    fireEvent.click(screen.getByRole("button", { name: "Add Completion" }));

    const celebration = await screen.findByTestId("celebration");
    expect(celebration).toHaveAttribute("data-variant", "blackout");
  });
});

describe("BingoGrid custom free space", () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  const customSquares: Square[] = [
    makeSquare("sq-a", 0, "Read a book"),
    { ...makeSquare("sq-center", 1, "Run a marathon"), isCustomFreeSpace: true },
    makeSquare("sq-b", 2, "Go swimming"),
    makeSquare("sq-c", 3, "Bake bread"),
  ];

  function renderCustom(completed: string[] = []) {
    render(
      <BingoGrid
        cardId={cardId}
        gridSize={2}
        squares={customSquares}
        initialCompletedSquareIds={completed}
        initialCounts={{}}
        initialLatestCompletionDates={{}}
      />,
    );
  }

  it("renders the custom center as an interactive check square with a star marker", () => {
    renderCustom();

    expect(screen.queryByText("Free space")).not.toBeInTheDocument();
    const button = screen.getByRole("button", {
      name: /: Run a marathon, center goal — not completed/,
    });
    expect(button).toHaveAttribute("aria-pressed", "false");
    expect(button.parentElement?.textContent).toContain("🌟");
  });

  it("shows the custom center as done once completed", () => {
    renderCustom(["sq-center"]);

    expect(
      screen.getByRole("button", { name: /: Run a marathon, center goal — completed/ }),
    ).toHaveAttribute("aria-pressed", "true");
  });
});

describe("BingoGrid hidden squares", () => {
  beforeAll(() => {
    globalThis.ResizeObserver ??= class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
  });

  beforeEach(() => {
    mockFriendHistory.mockReset();
  });

  function renderSquares(
    gridSquares: Square[],
    props: Partial<React.ComponentProps<typeof BingoGrid>> = {},
  ) {
    return render(
      <BingoGrid
        cardId={cardId}
        gridSize={2}
        squares={gridSquares}
        initialCompletedSquareIds={[]}
        initialCounts={{}}
        initialLatestCompletionDates={{}}
        {...props}
      />,
    );
  }

  describe("on the owner's board", () => {
    const owned = squares.map((square) =>
      square.id === "sq-check" || square.id === "sq-count"
        ? { ...square, hiddenFromFriends: true }
        : square,
    );

    it("marks hidden squares, keeps their labels and still opens the log form", () => {
      renderSquares(owned);

      expect(screen.getByText("Read a book")).toBeInTheDocument();
      expect(screen.getByText("Run 3 times")).toBeInTheDocument();
      expect(screen.getAllByText("🙈")).toHaveLength(2);

      fireEvent.click(
        screen.getByRole("button", {
          name: "Row 1 of 2, column 1 of 2: Read a book, hidden from friends — not completed, tap to log",
        }),
      );
      expect(
        screen.getByRole("dialog", { name: "Log completion for Read a book" }),
      ).toBeInTheDocument();
    });

    it("says a counter is hidden once, as text rather than on each button", () => {
      renderSquares(owned);

      expect(screen.getAllByText("Hidden from friends")).toHaveLength(1);
      expect(
        screen.getByRole("button", {
          name: "Row 1 of 2, column 2 of 2: Increase progress on Run 3 times",
        }),
      ).toBeInTheDocument();
    });

    it("marks them on an archived board, where tapping still opens the history", async () => {
      mockFriendHistory.mockResolvedValue({ ok: true, entries: [] });
      renderSquares(owned, { readOnly: true, friendUid });

      expect(screen.getAllByText("🙈")).toHaveLength(2);
      expect(screen.queryByText("Hidden from friends")).not.toBeInTheDocument();
      expect(
        screen.getByRole("button", {
          name: "Row 1 of 2, column 1 of 2: Read a book, hidden from friends — not completed yet, tap to view",
        }),
      ).toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", {
          name: "Row 1 of 2, column 2 of 2: Run 3 times, hidden from friends — 0/3, tap to view",
        }),
      );
      await waitFor(() =>
        expect(mockFriendHistory).toHaveBeenCalledWith(friendUid, cardId, "sq-count"),
      );
    });

    it("adds nothing to squares that aren't hidden", () => {
      const { container } = renderSquares(squares);
      expect(container).not.toHaveTextContent("🙈");
      expect(container).not.toHaveTextContent(/hidden from friends/i);
    });
  });

  describe("on a friend's board", () => {
    const redacted = squares.map((square) => ({
      ...square,
      label: "",
      hiddenFromFriends: true,
      isRedacted: true,
    }));

    it("shows obscured tiles that are announced and focusable but not tappable", () => {
      renderSquares(redacted, {
        readOnly: true,
        friendUid,
        initialCompletedSquareIds: ["sq-check"],
        initialCounts: { "sq-check": 1, "sq-count": 2 },
        // Never sent for a redacted square; the tile must not show one anyway.
        initialLatestCompletionDates: { "sq-check": dec1, "sq-count": nov20 },
      });

      const tiles = screen.getAllByRole("img");
      expect(tiles.map((tile) => tile.getAttribute("aria-label"))).toEqual([
        "Row 1 of 2, column 1 of 2: hidden square — completed",
        "Row 1 of 2, column 2 of 2: hidden square — 2/3",
        "Row 2 of 2, column 1 of 2: hidden square — not completed yet",
        "Row 2 of 2, column 2 of 2: hidden square — not completed yet",
      ]);
      for (const tile of tiles) {
        expect(tile).toHaveAttribute("tabindex", "0");
        expect(tile).toHaveTextContent("🙈");
        expect(tile).toHaveTextContent("Hidden");
        fireEvent.click(tile);
      }
      expect(tiles[1]).toHaveTextContent("2/3");
      expect(screen.queryByRole("button")).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.queryByText(/2026/)).not.toBeInTheDocument();
      expect(mockFriendHistory).not.toHaveBeenCalled();
    });

    it("still counts them toward bingo and progress", () => {
      renderSquares(redacted, {
        readOnly: true,
        friendUid,
        initialCompletedSquareIds: ["sq-check"],
        initialCounts: { "sq-check": 1, "sq-count": 3 },
      });

      expect(screen.getByText("Bingo!")).toBeInTheDocument();
      expect(screen.getByRole("progressbar")).toHaveAttribute("aria-valuenow", "50");
    });
  });
});
