import { test, expect } from "@playwright/test";
import { removeCard, seedCard, type SeededCard } from "../support/admin";

const NOTE = "Finished it on the train";
const DONE = "Row 1 of 3, column 1 of 3: Read a book";
const NOT_DONE = "Row 1 of 3, column 2 of 3: Bake bread";

test.describe("archiving a card", () => {
  let card: SeededCard;

  test.beforeEach(async () => {
    card = await seedCard({
      name: "Archive me",
      labels: [
        "Read a book",
        "Bake bread",
        "See a play",
        "Plant a tree",
        "Learn a song",
        "Visit a museum",
        "Write a letter",
        "Swim in a lake",
        "Try a new food",
      ],
      completedNote: NOTE,
    });
  });

  // The user is shared, and the dashboard counts all of their archived cards.
  test.afterEach(async () => {
    await removeCard(card.id);
  });

  test("makes it view only until it is unarchived", async ({ page }) => {
    const banner = page.getByText("This card is archived, so it’s view only.");
    const history = page.getByRole("dialog", { name: "Completion history for Read a book" });

    await test.step("archive from the edit page", async () => {
      await page.goto(`/dashboard/cards/${card.id}/edit`);
      await page.getByRole("button", { name: "Archive card" }).click();
      await page
        .getByRole("alertdialog", { name: "Archive card" })
        .getByRole("button", { name: "Yes, archive it" })
        .click();

      await expect(page).toHaveURL("/dashboard?archived=1");
      await expect(page.getByRole("link", { name: `Open ${card.name}` })).toHaveCount(0);

      // Collapsed by default: the card's tile only shows once it's opened.
      const archivedHeading = page.getByRole("heading", { name: "Archived (1)" });
      const viewLink = page.getByRole("link", { name: `View ${card.name}` });
      await expect(archivedHeading).toBeVisible();
      await expect(viewLink).toBeHidden();
      await archivedHeading.click();
      await expect(viewLink).toBeVisible();
      await viewLink.click();
    });

    await test.step("the archived card is view only", async () => {
      await expect(page).toHaveURL(`/dashboard/cards/${card.id}/play`);
      await expect(banner).toBeVisible();

      await page.getByRole("button", { name: `${DONE} — completed, tap to view` }).click();
      await expect(history.getByText(NOTE)).toBeVisible();
      await history.getByRole("button", { name: "Close" }).click();
      await expect(history).toHaveCount(0);

      // An unfinished square opens its (empty) history, not the log form.
      await expect(page.getByRole("button", { name: /tap to log/ })).toHaveCount(0);
      await page.getByRole("button", { name: `${NOT_DONE} — not completed yet` }).click();
      await expect(
        page.getByRole("dialog", { name: "Completion history for Bake bread" }),
      ).toBeVisible();
      await expect(page.getByRole("dialog", { name: /^Log completion/ })).toHaveCount(0);

      await page.goto(`/dashboard/cards/${card.id}/edit`);
      await expect(page).toHaveURL(`/dashboard/cards/${card.id}/play`);
      await expect(banner).toBeVisible();
    });

    await test.step("unarchiving puts it back in play", async () => {
      await page.getByRole("button", { name: "Unarchive" }).click();
      await expect(page.getByRole("status").filter({ hasText: "Unarchived!" })).toBeVisible();
      await expect(banner).toHaveCount(0);

      await page.goto("/dashboard");
      await expect(page.getByRole("heading", { name: /^Archived/ })).toHaveCount(0);
      await expect(page.getByText("1/9 done")).toBeVisible();
      await page.getByRole("link", { name: `Open ${card.name}` }).click();

      await page.getByRole("button", { name: `${DONE} — completed, tap to view` }).click();
      // The note is editable again, so it's a field's value here.
      await expect(history.getByRole("textbox", { name: /^Note/ })).toHaveValue(NOTE);
      await history.getByRole("button", { name: "Close" }).click();
      await expect(history).toHaveCount(0);

      await page.getByRole("button", { name: `${NOT_DONE} — not completed, tap to log` }).click();
      await page
        .getByRole("dialog", { name: "Log completion for Bake bread" })
        .getByRole("button", { name: "Add Completion" })
        .click();
      const logged = page.getByRole("button", { name: `${NOT_DONE} — completed, tap to view` });
      await expect(logged).toBeVisible();
      await page.reload();
      await expect(logged).toBeVisible();
    });
  });
});
