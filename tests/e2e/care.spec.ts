// M15 (docs/spec/16): the parents invite a specialist with their agreement, the specialist sees
// only their children, the parents read when they looked and can pause, widen and remove.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, person } from "./helpers";

const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.map(
    (v) => `${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );

async function inviteSpecialist(page: Page): Promise<string> {
  await page.goto("/family/care");
  await expect(page.getByText("Δεν έχεις προσκαλέσει κανέναν ειδικό.")).toBeVisible();
  await page.getByRole("link", { name: "Πρόσκληση ειδικού" }).click();
  const sheet = page.getByRole("dialog");
  // it opens on the specialist role
  await expect(sheet.getByRole("radio", { name: "Ειδικός", exact: true })).toBeChecked();
  const field = sheet.getByRole("group", { name: "Ειδικότητα" });
  await field.getByText("Εργοθεραπεία", { exact: true }).click();
  // what that field usually needs is already chosen
  const sees = sheet.getByRole("group", { name: "Τι βλέπει από την καθημερινότητα" });
  await expect(sees.getByRole("checkbox", { name: "Γεύμα" })).toBeChecked();
  await expect(sees.getByRole("checkbox", { name: "Σνακ" })).toBeChecked();
  await expect(sees.getByRole("checkbox", { name: "Ύπνος" })).not.toBeChecked();
  await expect(sees.getByRole("checkbox", { name: "Υγεία" })).toHaveCount(0);
  await sheet.getByLabel("Τίτλος, π.χ. Λογοθεραπεύτρια").fill("Εργοθεραπεύτρια");
  await sheet.getByLabel("Πώς τον/τη φωνάζετε; (προαιρετικό)").fill("Ελένη");

  // no link until the parent has read the list and agreed
  const create = sheet.getByRole("button", { name: "Δημιουργία συνδέσμου" });
  await expect(create).toBeDisabled();
  await expect(sheet.getByText("Παιδιά: Νίκος")).toBeVisible();
  await expect(sheet.getByText("Καταγραφές: Γεύμα, Σνακ")).toBeVisible();
  await expect(sheet.getByText(/Δεν βλέπει: υγεία, φωτογραφίες/)).toBeVisible();
  await sheet
    .getByRole("checkbox", { name: "Συμφωνώ να βλέπει ο/η Ελένη αυτά τα στοιχεία του/της Νίκος" })
    .check();
  await expect(create).toBeEnabled();
  await create.click();
  const url = await sheet.getByLabel("Σύνδεσμος").inputValue();
  await sheet.getByRole("button", { name: "Κλείσιμο" }).click();
  return url;
}

test("a specialist sees only their children, and the parents see when they looked", async ({
  page,
  browser,
}) => {
  await createFamily(page, "Νίκος");
  const url = await inviteSpecialist(page);

  const spec = await person(browser);
  const s = spec.page;
  await s.emulateMedia({ reducedMotion: "reduce" });
  await acceptInvite(s, url, "Ελένη Π.");
  await expect(s).toHaveURL(/\/care$/);
  await expect(s.getByRole("heading", { level: 1 })).toHaveText("Παιδιά");
  // a specialist has no day to log, and no insights or family
  const nav = s.getByRole("navigation");
  await expect(nav.getByRole("link")).toHaveText(["Φροντίδα", "Εγώ"]);
  expect(await violations(s)).toEqual([]);

  await s.getByRole("link", { name: /Νίκος/ }).click();
  await expect(s).toHaveURL(/\/care\/child\/[\w-]+\?f=/);
  await expect(s.getByRole("heading", { level: 1 })).toHaveText("Νίκος");
  await expect(s.getByText("Καταγραφές: Γεύμα, Σνακ")).toBeVisible();
  await expect(s.getByText("Οι γονείς βλέπουν πότε άνοιξες αυτή τη σελίδα.")).toBeVisible();
  expect(await violations(s)).toEqual([]);
  // "/" brings a specialist back to their children
  await s.goto("/");
  await expect(s).toHaveURL(/\/care$/);

  // The parents see the look.
  await page.goto("/family/care");
  const card = page.getByRole("article").filter({ hasText: "Ελένη" });
  await expect(card).toContainText("Εργοθεραπεία · Εργοθεραπεύτρια");
  await expect(card).toContainText("Βλέπει: Γεύμα, Σνακ · 30 μέρες πίσω");
  await expect(card).toContainText(/Τελευταία προβολή: \d+\/\d+, \d\d:\d\d/);
  // and the specialist is not among the family members
  await page.goto("/family");
  await expect(page.getByRole("main").getByRole("link", { name: /Ελένη/ })).toHaveCount(0);
  await spec.context.close();
});

test("the parents pause, widen with agreement, and remove the access", async ({
  page,
  browser,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await createFamily(page, "Νίκος");
  const url = await inviteSpecialist(page);
  const spec = await person(browser);
  const s = spec.page;
  await acceptInvite(s, url, "Ελένη Π.");
  await expect(s).toHaveURL(/\/care$/);

  await page.goto("/family/care");
  const card = page.getByRole("article").filter({ hasText: "Ελένη" });
  expect(await violations(page)).toEqual([]);

  // Pausing ends it at once, like a stranger; resuming gives it back.
  await card.getByRole("button", { name: "Παύση" }).click();
  await expect(card).toContainText("Σε παύση");
  await s.goto("/care");
  await expect(s).not.toHaveURL(/\/care$/);
  await card.getByRole("button", { name: "Συνέχιση" }).click();
  await expect(card).not.toContainText("Σε παύση");
  await s.goto("/care");
  await expect(s).toHaveURL(/\/care$/);

  // More than before needs the agreement again; less does not.
  await card.getByRole("button", { name: "Επεξεργασία πρόσβασης" }).click();
  const sheet = page.getByRole("dialog");
  const save = sheet.getByRole("button", { name: "Αποθήκευση" });
  await sheet
    .getByRole("group", { name: "Τι βλέπει από την καθημερινότητα" })
    .getByText("Διάθεση", { exact: true })
    .click();
  await expect(
    sheet.getByText(/Δίνεις περισσότερα από πριν: περισσότερες καταγραφές/),
  ).toBeVisible();
  await expect(save).toBeDisabled();
  await sheet.getByRole("checkbox", { name: /Συμφωνώ να βλέπει/ }).check();
  await expect(save).toBeEnabled();
  await save.click();
  await expect(sheet).toHaveCount(0);
  await expect(card).toContainText("Βλέπει: Γεύμα, Σνακ, Διάθεση");

  await card.getByRole("button", { name: "Επεξεργασία πρόσβασης" }).click();
  await sheet
    .getByRole("group", { name: "Τι βλέπει από την καθημερινότητα" })
    .getByText("Διάθεση", { exact: true })
    .click();
  await expect(sheet.getByText(/Δίνεις περισσότερα/)).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Αποθήκευση" })).toBeEnabled();
  await sheet.getByRole("button", { name: "Αποθήκευση" }).click();
  await expect(card).toContainText("Βλέπει: Γεύμα, Σνακ · 30");

  // The history shows the wider access.
  await page.goto("/family/settings");
  await expect(page.getByText("Περισσότερη πρόσβαση ειδικού").first()).toBeVisible();

  // Removing ends it for good.
  await page.goto("/family/care");
  await card.getByRole("button", { name: "Αφαίρεση", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Αφαίρεση", exact: true }).click();
  await expect(page.getByText("Δεν έχεις προσκαλέσει κανέναν ειδικό.")).toBeVisible();
  await s.goto("/care");
  await expect(s).not.toHaveURL(/\/care$/);
  await spec.context.close();
});
