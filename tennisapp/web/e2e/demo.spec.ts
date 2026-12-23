import { expect, test } from "./help.js";

test("the demo works with nobody signed in, and says it is one", async ({ page }) => {
  await page.goto("/demo");
  await expect(page.getByText("Demo. These players are made up.")).toBeVisible();
  await page.getByLabel("Type instead of talking").fill("find me a match");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Maya" })).toBeVisible();
  await page.getByRole("button", { name: "Ask Maya" }).click();
  await expect(page.locator(".said")).toContainText("Asked");
});

test("a missing file is missing, not the app's own page", async ({ request }) => {
  expect((await request.get("/ears/nope.wasm")).status()).toBe(404);
});
