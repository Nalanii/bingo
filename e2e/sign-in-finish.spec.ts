import { test, expect } from "@playwright/test";

test.describe("sign-in finish page", () => {
  test("visiting it directly shows the invalid-link message and a way back", async ({
    page,
  }) => {
    await page.goto("/sign-in/finish");

    await expect(
      page.getByText("This sign-in link is invalid or has already been used."),
    ).toBeVisible();
    await expect(page.getByRole("link", { name: "Get a new link" })).toHaveAttribute(
      "href",
      "/sign-in",
    );
  });
});
