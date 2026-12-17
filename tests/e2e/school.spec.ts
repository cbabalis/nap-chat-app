// M12 (docs/spec/09): a teacher, invited with a grant, logs lunch for the class.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, person } from "./helpers";

const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.map(
    (v) => `${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );

/** Every day, all day, so the test does not depend on when it runs. */
async function inviteTeacher(page: Page): Promise<string> {
  await page.goto("/family");
  await page.getByRole("link", { name: "Πρόσκληση με σύνδεσμο ή QR" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText("Νηπιαγωγός", { exact: true }).click();
  const days = sheet.getByRole("group", { name: "Ποιες μέρες" });
  for (const d of ["Δε", "Τρ", "Τε", "Πε", "Πα", "Σα", "Κυ"]) {
    const box = days.getByRole("checkbox", { name: d, exact: true });
    if (!(await box.isChecked())) await days.getByText(d, { exact: true }).click();
  }
  await sheet.getByRole("combobox", { name: "Από", exact: true }).selectOption("00:00");
  await sheet.getByRole("combobox", { name: "Έως", exact: true }).selectOption("23:45");
  await expect(sheet.getByRole("checkbox", { name: "Ύπνος", exact: true })).toHaveCount(0);
  await sheet.getByRole("button", { name: "Δημιουργία συνδέσμου" }).click();
  const url = await sheet.getByLabel("Σύνδεσμος").inputValue();
  await sheet.getByRole("button", { name: "Κλείσιμο" }).click();
  return url;
}

test("a teacher logs lunch for the whole class, and the parents see it", async ({
  page,
  browser,
}) => {
  await createFamily(page, "Νίκος");
  await page.evaluate(async () => {
    const me = await (await fetch("/api/me")).json();
    const res = await fetch(`/api/families/${me.lastFamilyId}/children`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: "Άννα", birthDate: null, school: null }),
    });
    if (!res.ok) throw new Error(`child ${res.status}`);
  });
  const url = await inviteTeacher(page);

  const teacher = await person(browser);
  const t = teacher.page;
  // entry animations fade text in; measure it once it is there
  await t.emulateMedia({ reducedMotion: "reduce" });
  await acceptInvite(t, url, "Κατερίνα");
  await expect(t).toHaveURL(/\/school$/);
  await expect(t.getByRole("heading", { level: 1 })).toHaveText("Σχολείο");
  await expect(t.getByRole("link", { name: "Τάσεις" })).toHaveCount(0);
  const kids = t.getByRole("list").filter({ hasText: "Νίκος" });
  await expect(kids.getByRole("button")).toHaveCount(2);
  expect(await violations(t)).toEqual([]);

  await t.getByRole("link", { name: "Μεσημεριανό", exact: true }).click();
  await expect(t.getByRole("heading", { level: 1 })).toHaveText("Μεσημεριανό για όλη την τάξη");
  expect(await violations(t)).toEqual([]);
  await t.getByLabel("Πόσο έφαγε: Άννα").selectOption("2");
  await t.getByRole("button", { name: "Καταχώριση για 2 παιδιά" }).click();
  await expect(t).toHaveURL(/\/school$/);
  await expect(t.getByText("Καταχωρίστηκε για 2 παιδιά.")).toBeVisible();
  await expect(kids.getByRole("button", { name: /Νίκος/ })).toContainText(/Μεσημεριανό \d\d:\d\d/);
  await expect(kids.getByRole("button", { name: /Άννα/ })).toContainText(/Μεσημεριανό \d\d:\d\d/);

  // A second time, both have it: nobody is ticked.
  await t.getByRole("link", { name: "Μεσημεριανό", exact: true }).click();
  await expect(t.getByText("υπάρχει ήδη")).toHaveCount(2);
  await expect(t.getByRole("button", { name: /Καταχώριση για 0/ })).toBeDisabled();
  await t.getByRole("link", { name: "Σχολείο" }).first().click();

  // One child's day: only what the grant allows.
  await kids.getByRole("button", { name: /Νίκος/ }).click();
  await expect(t).toHaveURL(/\/$/);
  await expect(t.getByRole("button", { name: /^Μεσημεριανό/ })).toBeVisible();
  await expect(t.getByRole("button", { name: /^Πρωινό/ })).toHaveCount(0);
  await expect(t.getByRole("button", { name: /^Ξύπνησε/ })).toHaveCount(0);
  await expect(t.getByText("Δεν έχει συγχρονιστεί")).toHaveCount(0);

  // The parents see who logged it.
  await page.goto("/day");
  await expect(page.getByRole("main")).toContainText("Κατερίνα");
  await expect(page.getByRole("main")).toContainText("Μεσημεριανό");
  await teacher.context.close();
});

test("the owner sees and changes a teacher's grant", async ({ page, browser }) => {
  await createFamily(page, "Νίκος");
  const url = await inviteTeacher(page);
  const teacher = await person(browser);
  await acceptInvite(teacher.page, url, "Κατερίνα");
  await expect(teacher.page).toHaveURL(/\/school$/);

  await page.goto("/family");
  await page
    .getByRole("main")
    .getByRole("link", { name: /Κατερίνα/ })
    .click();
  await expect(page.getByRole("main")).toContainText("00:00–23:45");
  await page.getByRole("combobox", { name: "Έως", exact: true }).selectOption("23:30");
  await page.getByRole("button", { name: "Αποθήκευση" }).click();
  await expect(page.getByRole("main")).toContainText("00:00–23:30");
  await teacher.context.close();
});
