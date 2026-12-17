// M11 (docs/spec/10): Excel workbook, JSON backup and the printable summary.
import { readFile } from "node:fs/promises";
import { inflateRawSync } from "node:zlib";
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, inviteFromFamily, person } from "./helpers";

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page) => page.getByRole("dialog");

/** The files of a ZIP (an .xlsx), by name. */
function unzip(bytes: Buffer): Map<string, string> {
  const files = new Map<string, string>();
  const end = bytes.length - 22;
  let at = bytes.readUInt32LE(end + 16);
  for (let i = 0; i < bytes.readUInt16LE(end + 10); i++) {
    const method = bytes.readUInt16LE(at + 10);
    const size = bytes.readUInt32LE(at + 20);
    const nameLength = bytes.readUInt16LE(at + 28);
    const offset = bytes.readUInt32LE(at + 42);
    const name = bytes.subarray(at + 46, at + 46 + nameLength).toString("utf8");
    const start = offset + 30 + bytes.readUInt16LE(offset + 26);
    const data = bytes.subarray(start, start + size);
    files.set(name, (method === 8 ? inflateRawSync(data) : data).toString("utf8"));
    at += 46 + nameLength;
  }
  return files;
}

async function logSome(page: Page) {
  await createFamily(page, "Νίκος");
  await page.goto("/");
  for (const name of ["Ξύπνησε", "Μεσημεριανό", "Σνακ"]) {
    await tile(page, name).click();
    await sheet(page).getByRole("button", { name: "Έτοιμο" }).click();
  }
  await expect(page.getByText("Δεν έχει συγχρονιστεί")).toHaveCount(0);
  await page.getByRole("link", { name: "Οικογένεια" }).click();
  await page.getByRole("button", { name: "Εξαγωγή δεδομένων" }).click();
}

test("Excel: entries, days and information, with Greek and real dates", async ({ page }) => {
  await logSome(page);
  await sheet(page).getByText("Excel", { exact: true }).click();
  const download = page.waitForEvent("download");
  await sheet(page).getByRole("button", { name: "Λήψη Excel" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe("routine_Nikos_all.xlsx");
  const files = unzip(await readFile((await file.path())!));
  expect(files.get("xl/workbook.xml")).toMatch(
    /<sheet name="Καταγραφές".*<sheet name="Ημέρες".*<sheet name="Πληροφορίες"/,
  );
  const entries = files.get("xl/worksheets/sheet1.xml")!;
  expect(entries).toContain(">Μεσημεριανό<");
  expect(entries).toContain(">Νίκος<");
  // the day is a date cell, not text
  expect(entries).toMatch(/<c r="B2" s="1"><v>\d{5}<\/v><\/c>/);
  const days = files.get("xl/worksheets/sheet2.xml")!;
  expect(days).toContain(">Πρωινό<");
  expect(days).toContain(">Σνακ<");
  expect(files.get("xl/worksheets/sheet3.xml")).toContain("Europe/Athens");
});

test("the JSON backup has everything, without sync bookkeeping", async ({ page }) => {
  await logSome(page);
  await sheet(page).getByText("Αντίγραφο (JSON)").click();
  // the period, child and tracker choices do not apply to a backup
  await expect(sheet(page).getByText("Περίοδος")).toHaveCount(0);
  const download = page.waitForEvent("download");
  await sheet(page).getByRole("button", { name: "Λήψη αντιγράφου" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^nap-chat_.+_\d{4}-\d\d-\d\d\.json$/);
  const backup = JSON.parse(await readFile((await file.path())!, "utf8"));
  expect(backup.version).toBe(1);
  expect(backup.children.map((c: { name: string }) => c.name)).toEqual(["Νίκος"]);
  expect(backup.entries).toHaveLength(3);
  expect(backup.entries[0]).not.toHaveProperty("field_clock");
  expect(backup.members).toHaveLength(1);
});

test("the summary is one printable page for the child", async ({ page }) => {
  await logSome(page);
  await sheet(page).getByText("Σύνοψη (PDF)").click();
  await sheet(page).getByText("Αυτός ο μήνας").click();
  await sheet(page).getByRole("button", { name: "Άνοιγμα σύνοψης" }).click();
  await expect(page).toHaveURL(/\/export\/summary\?child=.+&from=\d{4}-\d\d-01&to=/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Σύνοψη · Νίκος");
  await expect(page.getByText("1 ημέρα με καταγραφές")).toBeVisible();
  const meals = page.getByRole("table");
  await expect(meals.getByRole("row", { name: /Μεσημεριανό/ })).toContainText("1 από 1");
  await expect(page.getByText("Σνακ την εβδομάδα")).toBeVisible();

  await page.evaluate(() => {
    window.print = () => document.body.setAttribute("data-printed", "yes");
  });
  await page.getByRole("button", { name: "Αποθήκευση ως PDF" }).click();
  await expect(page.locator("body")).toHaveAttribute("data-printed", "yes");
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Αποθήκευση ως PDF" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  await page.getByRole("link", { name: "Πίσω" }).click();
  await expect(page).toHaveURL(/\/family$/);
});

test("a grandparent cannot open the summary", async ({ page, browser }) => {
  await createFamily(page, "Νίκος");
  const link = await inviteFromFamily(page, "Παππούδες");
  const gran = await person(browser);
  await acceptInvite(gran.page, link, "Γιαγιά");
  await gran.page.goto("/export/summary?child=x");
  await expect(gran.page).toHaveURL(/\/$/);
  await gran.context.close();
});
