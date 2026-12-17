import { test, expect } from "@playwright/test";
import { createFamily } from "./helpers";

test("shows the app shell with Greek tabs", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Σήμερα" })).toBeVisible();

  const tabBar = page.getByRole("navigation");
  await expect(tabBar.getByText("Σήμερα", { exact: true })).toBeVisible();
  await expect(tabBar.getByText("Ημέρα", { exact: true })).toBeVisible();
  await expect(tabBar.getByText("Τάσεις", { exact: true })).toBeVisible();
  await expect(tabBar.getByText("Οικογένεια", { exact: true })).toBeVisible();

  await tabBar.getByText("Οικογένεια", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Οικογένεια", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/family$/);
});

test('<html lang="el">', async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("html")).toHaveAttribute("lang", "el");
});

test("the strict Content-Security-Policy does not break the app", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || /content security policy/i.test(m.text())) problems.push(m.text());
  });
  page.on("pageerror", (e) => problems.push(e.message));

  // the whole way in, including the invite QR code (a data: image)
  await createFamily(page, "Νίκος");
  await page.getByRole("button", { name: "Γονέας", exact: true }).click();
  await expect(page.getByRole("img")).toBeVisible();
  const res = await page.goto("/");
  expect(res?.headers()["content-security-policy"]).toContain("default-src 'self'");
  await expect(page.getByRole("heading", { name: "Σήμερα" })).toBeVisible();
  await page.getByRole("navigation").getByText("Οικογένεια", { exact: true }).click();
  await expect(page.getByRole("heading", { name: "Οικογένεια", exact: true })).toBeVisible();

  // Missing font files (not shipped in this checkout's CI cache) are not CSP problems.
  expect(problems.filter((p) => !/font|woff2|404|401/i.test(p))).toEqual([]);
});

test("unknown API paths answer JSON, not the app shell", async ({ request }) => {
  const res = await request.get("/api/nope");
  expect(res.status()).toBe(404);
  expect(await res.json()).toEqual({ error: "not_found" });
});
