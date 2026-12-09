import { test, expect } from "@playwright/test";

test.describe("sign-in page", () => {
  test("the header Sign in link opens a page with Google and email options", async ({
    page,
  }) => {
    await page.goto("/");
    await page
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name: "Sign in" })
      .click();

    await expect(page).toHaveURL("/sign-in");
    await expect(
      page.getByRole("heading", { level: 1, name: "Sign in or create an account" }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Continue with Google" }),
    ).toBeVisible();
    await expect(page.getByRole("textbox", { name: "Email" })).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Email me a sign-in link" }),
    ).toBeVisible();
  });
});
