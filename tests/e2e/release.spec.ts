// M7 (docs/spec/14): shortcuts, install guide, export, offline and error states.
import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { createFamily } from "./helpers";

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page) => page.getByRole("dialog");

/** As if opened from the home screen. */
const installed = (page: Page) =>
  page.addInitScript(() => Object.defineProperty(navigator, "standalone", { get: () => true }));

test("a ?log= link in the browser only opens the sheet, unsaved (SEC-27)", async ({ page }) => {
  await createFamily(page, "Νίκος");
  for (const link of ["/?log=snack", "/?log=snack&source=shortcut"]) {
    await page.goto(link);
    await expect(sheet(page)).toContainText("Σνακ");
    await expect(sheet(page)).not.toContainText("Αποθηκεύτηκε");
    await expect(page).toHaveURL(/\/$/);
    await page.keyboard.press("Escape");
    await expect(tile(page, "Σνακ")).toContainText("σήμερα: 0");
  }
  await page.goto("/?log=nonsense&source=shortcut");
  await expect(tile(page, "Σνακ")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
});

test("a shortcut in the installed app saves at once, and a reload does not repeat it", async ({
  page,
}) => {
  await installed(page);
  await createFamily(page, "Νίκος");
  await page.goto("/?log=snack&source=shortcut");
  await expect(sheet(page)).toContainText("Αποθηκεύτηκε ✓");
  await sheet(page).getByRole("button", { name: "Έτοιμο" }).click();
  await page.reload();
  await expect(tile(page, "Σνακ")).toContainText("σήμερα: 1");
});

test("the install guide is offered on Today until put away", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/");
  const card = page.getByRole("complementary", { name: "Βάλε την εφαρμογή στην αρχική οθόνη" });
  await card.getByRole("link").click();
  await expect(page).toHaveURL(/\/install$/);
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "Κλείσιμο" }).click();
  await card.getByRole("button", { name: "Αργότερα" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(tile(page, "Σνακ")).toBeVisible();
  await expect(card).toHaveCount(0);
});

test("the CSV has a Latin file name, the BOM, and only what was asked for", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/");
  for (const name of ["Σνακ", "Μεσημεριανό"]) {
    await tile(page, name).click();
    await sheet(page).getByRole("button", { name: "Έτοιμο" }).click();
  }
  await page.getByRole("link", { name: "Οικογένεια" }).click();
  await page.getByRole("button", { name: "Εξαγωγή δεδομένων" }).click();
  await sheet(page).getByText("Αυτή η εβδομάδα").click();
  await sheet(page).getByRole("checkbox", { name: "Σνακ" }).uncheck({ force: true });
  const download = page.waitForEvent("download");
  await sheet(page).getByRole("button", { name: "Λήψη CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^routine_Nikos_\d{4}-\d\d-\d\d_\d{4}-\d\d-\d\d\.csv$/);
  const text = await readFile((await file.path())!, "utf8");
  expect(text.startsWith("﻿")).toBe(true);
  expect(text).toContain("Μεσημεριανό");
  expect(text).not.toContain("Σνακ");
});

test("management screens say they need a connection; unknown addresses lead home", async ({
  page,
  context,
}) => {
  await createFamily(page, "Νίκος");
  await page.goto("/family");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByText("Χρειάζεται σύνδεση")).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByText("Χρειάζεται σύνδεση")).toHaveCount(0);
  await page.goto("/no/such/place");
  await expect(tile(page, "Σνακ")).toBeVisible();
});

test("every answer carries the security headers", async ({ request }) => {
  for (const url of ["/", "/api/health", "/manifest.webmanifest", "/sw.js"]) {
    const headers = (await request.get(url)).headers();
    expect(headers["content-security-policy"]).toContain("default-src 'self'");
    expect(headers["x-content-type-options"]).toBe("nosniff");
    expect(headers["x-frame-options"]).toBe("DENY");
    expect(headers["referrer-policy"]).toBe("no-referrer");
  }
  const manifest = await (await request.get("/manifest.webmanifest")).json();
  for (const s of manifest.shortcuts) expect(s.url).toContain("source=shortcut");
});
