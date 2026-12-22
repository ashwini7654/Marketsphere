import { expect, test } from "@playwright/test";

test.describe("MarketSphere E2E Smoke Flows", () => {
  test("storefront loads and displays catalog navigation", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("link", { name: "MarketSphere" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Returns" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Promos" })).toBeVisible();
    await expect(page.getByRole("link", { name: "Settlements" })).toBeVisible();
  });

  test("sign-in page enforces client-side validation", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /sign in/i }).click();
    await expect(page.getByRole("alert")).toContainText(/valid email/i);
  });

  test("promotions page loads and shows validator controls", async ({ page }) => {
    await page.goto("/promotions");
    await expect(
      page.getByRole("heading", { name: /promotions/i }),
    ).toBeVisible();
    await expect(page.getByLabel(/promo code/i)).toBeVisible();
  });

  test("returns page loads request form", async ({ page }) => {
    await page.goto("/returns");
    await expect(
      page.getByRole("heading", { name: /returns & refunds/i }),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: /submit return request/i }),
    ).toBeVisible();
  });

  test("assistant drawer opens and remains non-blocking", async ({ page }) => {
    await page.goto("/");
    const assistantButton = page.getByRole("button", { name: /assistant/i });
    if (await assistantButton.isVisible()) {
      await assistantButton.click();
      await expect(
        page.getByRole("dialog", { name: /marketsphere assistant/i }),
      ).toBeVisible();
      await page.getByRole("button", { name: /close assistant/i }).click();
    }
    await expect(page.getByRole("link", { name: /cart/i })).toBeVisible();
  });
});
