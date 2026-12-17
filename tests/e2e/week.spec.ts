// M9 acceptance (docs/spec/14): the week at a glance.
import { test, expect, type Page } from "@playwright/test";
import { createFamily, daysAgoAt, isoWeek } from "./helpers";

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });

test("meals, snacks and nights of the week, reached from the day", async ({ page }) => {
  // Logged on the evening before, so everything is in the past for the server.
  const evening = daysAgoAt(1, 21, 0);
  await page.clock.setFixedTime(evening);
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await tile(page, "Πρωινό").click();
  await page.getByRole("dialog").getByText("Όλο", { exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Έτοιμο" }).click();
  await tile(page, "Σνακ").click();
  await page.getByRole("dialog").getByRole("button", { name: "Έτοιμο" }).click();

  await page.goto("/day");
  await page.getByRole("link", { name: "Εβδομάδα" }).click();
  await expect(page).toHaveURL(new RegExp(`/week/${isoWeek(evening)}$`));
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    /^Εβδομάδα \d+(\/\d+)?–\d+\/\d+$/,
  );

  const table = page.getByRole("table");
  const day = new Date(evening).toLocaleDateString("en-CA", { timeZone: "Europe/Athens" });
  const column = await table
    .getByRole("columnheader")
    .evaluateAll(
      (ths, d) =>
        ths.findIndex((th) => th.querySelector("a")?.getAttribute("href") === `/day/${d}`),
      day,
    );
  expect(column).toBeGreaterThanOrEqual(0);
  const cell = (row: string) =>
    table
      .getByRole("row", { name: new RegExp(`^${row}`) })
      .getByRole("cell")
      .nth(column);
  await expect(cell("Πρωινό")).toHaveText("Όλο");
  await expect(cell("Σνακ")).toHaveText(/^1\s*1 σνακ$/);
  await expect(cell("Μεσημεριανό")).toHaveText("✕δεν καταγράφηκε");

  await expect(page.getByRole("heading", { name: "Βραδινός ύπνος" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Επόμενη εβδομάδα" })).toBeDisabled();
  await page.getByRole("button", { name: "Προηγούμενη εβδομάδα" }).click();
  await expect(page).not.toHaveURL(new RegExp(`/week/${isoWeek(evening)}$`));
  await expect(page.getByRole("link", { name: "Ημέρα", exact: true }).first()).toBeVisible();

  // a day in the grid opens that day
  await page.goto(`/week/${isoWeek(evening)}`);
  await table.getByRole("link").nth(column).click();
  await expect(page).toHaveURL(new RegExp(`/day/${day}$`));
});

test("an unknown or too old week shows the current one", async ({ page }) => {
  await page.clock.setFixedTime(daysAgoAt(1, 12, 0));
  await createFamily(page, "Νίκος");
  for (const path of ["/week/2026-W99", "/week/2020-W10", "/week/nonsense"]) {
    await page.goto(path);
    await expect(page.getByRole("button", { name: "Επόμενη εβδομάδα" })).toBeDisabled();
  }
});
