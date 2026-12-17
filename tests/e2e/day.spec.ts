// M5 acceptance (docs/spec/14): the night screen and the day timeline.
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, daysAgoAt, inviteFromFamily, person } from "./helpers";

const BEDTIME = daysAgoAt(2, 21, 15);
const WOKE = daysAgoAt(1, 7, 5);

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page) => page.getByRole("dialog");
const close = async (page: Page) => {
  await sheet(page).getByRole("button", { name: "Έτοιμο", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
};
const rows = (page: Page) => page.getByRole("main").getByRole("listitem");
const summary = (page: Page) => page.getByRole("region", { name: "Σύνοψη ημέρας" });
const toDay = async (page: Page) => {
  await page.getByRole("link", { name: "Ημέρα" }).click();
  await expect(page.getByRole("button", { name: "Προηγούμενη ημέρα" })).toBeVisible();
};

test("bed at 21:15 and up at 07:05 is one night of 9h50 on the day it began", async ({ page }) => {
  await page.clock.setFixedTime(BEDTIME);
  await createFamily(page, "Νίκος");
  await page.goto("/");

  await tile(page, "Ύπνος").click();
  await expect(page).toHaveURL(/\/bedtime$/);
  await expect(page.getByRole("heading", { name: "Καληνύχτα" })).toBeVisible();
  await expect(page.getByText("Στο κρεβάτι από 21:15")).toBeVisible();
  // the night palette, in a browser set to the light theme
  await expect(page.getByRole("heading", { name: "Καληνύχτα" })).toHaveCSS(
    "color",
    "rgb(243, 239, 230)",
  );
  await page.getByText("σε 15′", { exact: true }).click();
  await page.getByText("Παραμύθι", { exact: true }).click();
  await page.getByRole("button", { name: "Ξύπνησε τη νύχτα (+1)" }).click();
  await expect(page.getByText("Ξυπνήματα: 1")).toBeVisible();
  await expect(page.getByRole("radio", { name: "σε 15′" })).toBeChecked();

  // morning, the app opened again
  await page.clock.setFixedTime(WOKE);
  await page.goto("/bedtime");
  await page.getByRole("button", { name: "Ξύπνησε για τη μέρα" }).click();
  await expect(sheet(page)).toContainText("07:05 · Αποθηκεύτηκε ✓");
  await close(page);
  await expect(page.getByRole("list", { name: "Χρονόμετρα" })).toHaveCount(0);

  await toDay(page);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Ξύπνησε");
  await page.getByRole("button", { name: "Προηγούμενη ημέρα" }).click();
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("21:15–07:05");
  await expect(rows(page)).toContainText("Ύπνος · 9ώ 50′");
  // from falling asleep, fifteen minutes later
  await expect(summary(page)).toContainText("9ώ 35′");
  await page.getByRole("button", { name: "Επόμενη ημέρα" }).click();
  await expect(rows(page)).toContainText("Ξύπνησε");
});

test("the night screen offers undo, and leaving it does not bounce back", async ({ page }) => {
  await page.clock.setFixedTime(BEDTIME);
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await tile(page, "Ύπνος").click();
  await page.getByRole("button", { name: "Αναίρεση" }).click();
  await expect(tile(page, "Ύπνος")).not.toHaveAccessibleName(/έγινε/);

  await tile(page, "Ύπνος").click();
  await page.getByRole("button", { name: "Κλείσιμο" }).click();
  await expect(tile(page, "Ύπνος")).toHaveAccessibleName(/έγινε/);
  await expect(page).toHaveURL(/\/$/);
  // the app opened anew in the evening goes to the night screen
  await page.reload();
  await expect(page).toHaveURL(/\/bedtime$/);
});

test("edit and delete from the timeline; a grandparent cannot touch a parent's entry", async ({
  browser,
}) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Νίκος");
  const url = await inviteFromFamily(owner.page, "Παππούδες");
  const gran = await person(browser);
  await acceptInvite(gran.page, url, "Γιαγιά");

  await owner.page.goto("/");
  await tile(owner.page, "Μεσημεριανό").click();
  await sheet(owner.page).getByText("Μισό", { exact: true }).click();
  await close(owner.page);
  await toDay(owner.page);
  await expect(rows(owner.page)).toContainText("Μεσημεριανό · Μισό");
  await expect(summary(owner.page)).toContainText("Γεύματα1/");

  await toDay(gran.page);
  await expect(rows(gran.page)).toContainText("από Αντώνης");
  await rows(gran.page).getByRole("button").click();
  await expect(sheet(gran.page)).toContainText("Δεν μπορείς να το αλλάξεις");
  await expect(sheet(gran.page).getByRole("radio", { name: "Όλο" })).toBeDisabled();
  await expect(sheet(gran.page).getByRole("button", { name: "Διαγραφή" })).toHaveCount(0);
  await close(gran.page);

  await rows(owner.page).getByRole("button").click();
  await sheet(owner.page).getByRole("button", { name: "Διαγραφή" }).click();
  await expect(rows(owner.page)).toHaveCount(0);
  await expect(rows(gran.page)).toHaveCount(0);
  await owner.page.getByRole("button", { name: "Αναίρεση" }).click();
  await expect(rows(gran.page)).toHaveCount(1);

  await owner.context.close();
  await gran.context.close();
});

test("the same meal logged on two phones offline is flagged and can be removed", async ({
  browser,
}) => {
  const a = await person(browser);
  await createFamily(a.page, "Νίκος");
  const url = await inviteFromFamily(a.page, "Γονέας");
  const b = await person(browser);
  await acceptInvite(b.page, url, "Μαρία");
  await a.page.goto("/");
  await expect(tile(b.page, "Μεσημεριανό")).toBeVisible();

  await a.context.setOffline(true);
  await b.context.setOffline(true);
  for (const page of [a.page, b.page]) {
    await tile(page, "Μεσημεριανό").click();
    await close(page);
  }
  await a.context.setOffline(false);
  await b.context.setOffline(false);

  await toDay(a.page);
  await expect(rows(a.page)).toHaveCount(2);
  await expect(rows(a.page).filter({ hasText: "πιθανό διπλό" })).toHaveCount(1);
  await a.page.getByRole("button", { name: "Διαγραφή του διπλού" }).click();
  await expect(rows(a.page)).toHaveCount(1);
  await a.context.close();
  await b.context.close();
});

test("an entry added to a past day, at a time of its own, and only there", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await toDay(page);
  await page.getByRole("button", { name: "Προηγούμενη ημέρα" }).click();
  await expect(page.getByText("Καμία καταγραφή αυτή την ημέρα.")).toBeVisible();
  await page.getByRole("button", { name: "Πρόσθεσε καταγραφή" }).click();
  await sheet(page).getByRole("button", { name: "Μεσημεριανό" }).click();
  // the time is asked first, and nothing is saved until it is done
  await expect(sheet(page).getByRole("button", { name: "Έτοιμο", exact: true })).toBeVisible();
  await expect(sheet(page)).toContainText("Ώρα");
  await expect(rows(page)).toHaveCount(0);
  await sheet(page).getByText("Μισό", { exact: true }).click();
  await close(page);
  await expect(rows(page)).toContainText("Μεσημεριανό · Μισό");
  // it is on yesterday, not on today
  await page.getByRole("button", { name: "Επόμενη ημέρα" }).click();
  await expect(rows(page)).toHaveCount(0);
});

test("a double tap on waking up is one wake-up, and moving it moves the end of the night", async ({
  page,
}) => {
  await page.clock.setFixedTime(BEDTIME);
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await tile(page, "Ύπνος").click();
  await expect(page).toHaveURL(/\/bedtime$/);

  await page.clock.setFixedTime(WOKE);
  await page.goto("/bedtime");
  await page.getByRole("button", { name: "Ξύπνησε για τη μέρα" }).dblclick();
  await expect(sheet(page)).toContainText("07:05 · Αποθηκεύτηκε ✓");
  await close(page);

  await toDay(page);
  await expect(page.getByText("πιθανό διπλό")).toHaveCount(0);
  await expect(rows(page)).toHaveCount(1);
  await expect(rows(page)).toContainText("Ξύπνησε");

  // the wake-up put back to 07:10: the night is five minutes longer
  await rows(page).getByRole("button").click();
  await sheet(page).getByText("Άλλη ώρα…", { exact: true }).click();
  await sheet(page).getByLabel("Ώρα: λεπτά").selectOption("10");
  await close(page);
  await page.getByRole("button", { name: "Προηγούμενη ημέρα" }).click();
  await expect(rows(page)).toContainText("21:15–07:10");
  await expect(rows(page)).toContainText("Ύπνος · 9ώ 55′");
});
