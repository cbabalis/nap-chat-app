// M14 acceptance (docs/decisions.md): a family makes its own tracker, logs it from Today in one
// tap, sees it in the day and in the files, a grandparent logs it too, and putting it away keeps
// what was recorded.
import AxeBuilder from "@axe-core/playwright";
import { readFile } from "node:fs/promises";
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, inviteFromFamily, person } from "./helpers";

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page) => page.getByRole("dialog");
const rows = (page: Page) => page.getByRole("main").getByRole("listitem");

/** Owner → Οικογένεια → Δικοί μου καταγραφείς → a new one with a choice and a number. */
async function makeWords(page: Page) {
  await page.goto("/family");
  await page.getByRole("link", { name: "Δικοί μου καταγραφείς" }).click();
  await expect(page.getByText("Δεν έχεις φτιάξει ακόμα κανέναν.")).toBeVisible();
  await page.getByRole("link", { name: "Νέος καταγραφέας" }).click();
  await page.getByLabel("Όνομα", { exact: true }).fill("Νέες λέξεις");
  // each field is a card of its own; its name changes as the field is named
  const card = (n: number) => page.locator("fieldset.card").nth(n);
  await page.getByRole("button", { name: "Προσθήκη πεδίου" }).click();
  await card(0).getByLabel("Όνομα πεδίου").fill("Πλαίσιο");
  await card(0).getByPlaceholder("Επιλογή 1").fill("Παιχνίδι");
  await card(0).getByPlaceholder("Επιλογή 2").fill("Βόλτα");
  await page.getByRole("button", { name: "Προσθήκη πεδίου" }).click();
  await card(1).getByLabel("Όνομα πεδίου").fill("Πόσες");
  await card(1).getByText("Αριθμός", { exact: true }).click();
  await page.getByRole("button", { name: "Αποθήκευση", exact: true }).click();
  await expect(page).toHaveURL(/\/family\/trackers$/);
}

test("made, logged in one tap, seen in the day, and kept when put away", async ({ browser }) => {
  const a = await person(browser);
  await createFamily(a.page, "Νίκος");
  await makeWords(a.page);
  await expect(a.page.getByRole("link", { name: /Νέες λέξεις/ })).toContainText("Πλαίσιο, Πόσες");

  await a.page.goto("/");
  await expect(tile(a.page, "Νέες λέξεις")).toHaveAccessibleName(/σήμερα: 0/);
  await tile(a.page, "Νέες λέξεις").click();
  // the tap saved it; the choice comes after
  await expect(sheet(a.page)).toContainText("Αποθηκεύτηκε ✓");
  await sheet(a.page).getByText("Βόλτα", { exact: true }).click();
  await sheet(a.page).getByRole("button", { name: "+" }).click();
  await sheet(a.page).getByRole("button", { name: "+" }).click();
  await sheet(a.page).getByRole("button", { name: "Έτοιμο" }).click();
  await expect(tile(a.page, "Νέες λέξεις")).toHaveAccessibleName(/σήμερα: 1/);

  await a.page.getByRole("link", { name: "Ημέρα" }).click();
  await expect(rows(a.page).filter({ hasText: "Νέες λέξεις" })).toContainText("Βόλτα");
  await expect(rows(a.page).filter({ hasText: "Νέες λέξεις" })).toContainText("Πόσες: 2");

  // the file says what it means
  await a.page.getByRole("link", { name: "Οικογένεια" }).click();
  await a.page.getByRole("button", { name: "Εξαγωγή δεδομένων" }).click();
  await expect(sheet(a.page).getByText("Νέες λέξεις", { exact: true })).toBeVisible();
  const download = a.page.waitForEvent("download");
  await sheet(a.page).getByRole("button", { name: "Λήψη CSV" }).click();
  const csv = await readFile((await (await download).path())!, "utf8");
  const [header, ...lines] = csv.trim().split("\r\n");
  expect(header).toContain("Πλαίσιο");
  expect(header).toContain("Πόσες");
  const mine = lines.find((l) => l.includes("Νέες λέξεις"))!;
  expect(mine).toContain("Βόλτα");
  await sheet(a.page).getByRole("button", { name: "Κλείσιμο" }).click();

  // put away: no tile any more, but the day still has it
  await a.page.goto("/family/trackers");
  await a.page.getByRole("link", { name: /Νέες λέξεις/ }).click();
  await a.page.getByRole("button", { name: "Βάλε σε αναστολή" }).click();
  await expect(a.page).toHaveURL(/\/family\/trackers$/);
  await expect(a.page.getByRole("region", { name: "Σε αναστολή" })).toContainText("Νέες λέξεις");
  await a.page.goto("/");
  await expect(tile(a.page, "Μεσημεριανό")).toBeVisible();
  await expect(tile(a.page, "Νέες λέξεις")).toHaveCount(0);
  await a.page.getByRole("link", { name: "Ημέρα" }).click();
  await expect(rows(a.page).filter({ hasText: "Νέες λέξεις" })).toContainText("Βόλτα");
  await a.context.close();
});

test("a grandparent logs it too, and the child's own settings can turn it off", async ({
  browser,
}) => {
  const a = await person(browser);
  await createFamily(a.page, "Νίκος");
  await makeWords(a.page);
  const url = await inviteFromFamily(a.page, "Παππούδες");

  const g = await person(browser);
  await acceptInvite(g.page, url, "Γιαγιά");
  await g.page.goto("/");
  await expect(tile(g.page, "Νέες λέξεις")).toBeVisible();
  await tile(g.page, "Νέες λέξεις").click();
  await sheet(g.page).getByText("Παιχνίδι", { exact: true }).click();
  await sheet(g.page).getByRole("button", { name: "Έτοιμο" }).click();
  await expect(tile(g.page, "Νέες λέξεις")).toHaveAccessibleName(/σήμερα: 1/);
  // a grandparent has no way to make or change trackers
  await g.page.goto("/family");
  await expect(g.page.getByRole("link", { name: "Δικοί μου καταγραφείς" })).toHaveCount(0);
  await g.page.goto("/family/trackers");
  await expect(g.page).toHaveURL(/\/family$/);

  // the parent sees it, and turns it off for the child
  await a.page.goto("/");
  await expect(tile(a.page, "Νέες λέξεις")).toHaveAccessibleName(/σήμερα: 1/);
  await a.page.goto("/family");
  await a.page.getByRole("link", { name: /Νίκος/ }).click();
  // saved at once, so the box follows the server
  await a.page.getByRole("checkbox", { name: "Νέες λέξεις" }).click();
  await expect(a.page.getByRole("checkbox", { name: "Νέες λέξεις" })).not.toBeChecked();
  await a.page.goto("/");
  await expect(tile(a.page, "Μεσημεριανό")).toBeVisible();
  await expect(tile(a.page, "Νέες λέξεις")).toHaveCount(0);
  await a.context.close();
  await g.context.close();
});

test("fields and choices can be added later, but a used one is only put away", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await makeWords(page);
  await page.getByRole("link", { name: /Νέες λέξεις/ }).click();
  // the kind of a saved field is fixed
  const first = page.getByRole("group", { name: "Πλαίσιο" });
  await expect(first).toContainText("Μία επιλογή");
  await expect(first.getByRole("button", { name: "Διαγραφή" })).toHaveCount(0);
  await first.getByRole("button", { name: "Απόκρυψη" }).first().click();
  // a new field can still be removed before saving
  await page.getByRole("button", { name: "Προσθήκη πεδίου" }).click();
  // (its two choices have their own "Διαγραφή"; the field's is the last of the card)
  const added = page.locator("fieldset.card").nth(2);
  await expect(added).toBeVisible();
  await added.getByRole("button", { name: "Διαγραφή" }).last().click();
  await expect(page.locator("fieldset.card")).toHaveCount(2);
  await page.emulateMedia({ reducedMotion: "reduce" });
  const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(found.violations.map((v) => v.id)).toEqual([]);
  await page.getByRole("button", { name: "Αποθήκευση", exact: true }).click();
  await expect(page).toHaveURL(/\/family\/trackers$/);

  await page.goto("/");
  await tile(page, "Νέες λέξεις").click();
  // "Παιχνίδι" was put away, so only "Βόλτα" is offered
  await expect(sheet(page).getByText("Βόλτα", { exact: true })).toBeVisible();
  await expect(sheet(page).getByText("Παιχνίδι", { exact: true })).toHaveCount(0);
});

test("a name is needed, and a choice needs two", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/family/trackers/new");
  await page.getByRole("button", { name: "Αποθήκευση", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText("Δώσε όνομα.");
  await page.getByLabel("Όνομα", { exact: true }).fill("Κάτι");
  await page.getByRole("button", { name: "Προσθήκη πεδίου" }).click();
  await page.locator("fieldset.card").getByLabel("Όνομα πεδίου").fill("Τι");
  await page.getByPlaceholder("Επιλογή 1").fill("Μία");
  await page.getByRole("button", { name: "Αποθήκευση", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "Χρειάζονται τουλάχιστον δύο επιλογές με όνομα.",
  );
  await page.getByPlaceholder("Επιλογή 2").fill("Δύο");
  await page.getByRole("button", { name: "Αποθήκευση", exact: true }).click();
  await expect(page).toHaveURL(/\/family\/trackers$/);
});
