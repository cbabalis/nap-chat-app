// M16 (docs/spec/16): a specialist writes a goal and a 5-a-week exercise; a parent logs it from
// Today in one tap and sets the help level; a grandparent sees it only once a parent shares it,
// and never the goal's text.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, inviteFromFamily, person } from "./helpers";

const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.map(
    (v) => `${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );

const GOAL = "Να λέει προτάσεις 3 λέξεων";
const CLINICAL = "Περιγραφή μόνο για τους γονείς και τον θεραπευτή";
const EXERCISE = "Λέξεις στο βιβλίο";

async function inviteSpeech(page: Page): Promise<string> {
  await page.goto("/family/care");
  await page.getByRole("link", { name: "Πρόσκληση ειδικού" }).click();
  const sheet = page.getByRole("dialog");
  await sheet
    .getByRole("group", { name: "Ειδικότητα" })
    .getByText("Λογοθεραπεία", { exact: true })
    .click();
  await sheet.getByLabel("Τίτλος, π.χ. Λογοθεραπεύτρια").fill("Λογοθεραπεύτρια");
  await sheet.getByRole("checkbox", { name: /Συμφωνώ να βλέπει/ }).check();
  await sheet.getByRole("button", { name: "Δημιουργία συνδέσμου" }).click();
  const url = await sheet.getByLabel("Σύνδεσμος").inputValue();
  await sheet.getByRole("button", { name: "Κλείσιμο" }).click();
  return url;
}

test.setTimeout(90_000);

test("goal and exercise by the specialist, done from Today, shared with a grandparent", async ({
  page,
  browser,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await createFamily(page, "Νίκος");
  const grandparentUrl = await inviteFromFamily(page, "Παππούδες");
  const specialistUrl = await inviteSpeech(page);

  // The specialist writes the goal, then the exercise under it.
  const spec = await person(browser);
  const s = spec.page;
  await s.emulateMedia({ reducedMotion: "reduce" });
  await acceptInvite(s, specialistUrl, "Μαρία Λ.");
  await expect(s).toHaveURL(/\/care$/);
  await s.getByRole("link", { name: /Νίκος/ }).click();
  await expect(s.getByText("Δεν υπάρχουν στόχοι ακόμα.")).toBeVisible();
  await s.getByRole("button", { name: "Νέος στόχος" }).click();
  const goalSheet = s.getByRole("dialog");
  // she can write goals only in her own field: no choice of field is offered
  await expect(goalSheet.getByRole("group", { name: "Ειδικότητα" })).toHaveCount(0);
  await goalSheet.getByLabel(/^Στόχος, π.χ./).fill(GOAL);
  await goalSheet.getByLabel("Περιγραφή (προαιρετικά)").fill(CLINICAL);
  await goalSheet.getByRole("button", { name: "Αποθήκευση" }).click();
  const card = s.getByRole("article").filter({ hasText: GOAL });
  await expect(card).toContainText("Λογοθεραπεία");
  await card.getByRole("button", { name: "Νέα άσκηση" }).click();
  const exSheet = s.getByRole("dialog");
  await exSheet.getByLabel("Τίτλος άσκησης").fill(EXERCISE);
  await exSheet.getByLabel("Οδηγίες, βήμα βήμα").fill("Δείξε μια εικόνα και ζήτα μια πρόταση.");
  await exSheet.getByLabel("Πόσες φορές").selectOption("5");
  // only a parent decides who else sees an exercise
  await expect(exSheet.getByText("Ποιοι άλλοι τη βλέπουν")).toHaveCount(0);
  await exSheet.getByRole("button", { name: "Αποθήκευση" }).click();
  await expect(card).toContainText(`${EXERCISE} · 5 την εβδομάδα`);
  expect(await violations(s)).toEqual([]);

  // A parent sees the tile on Today and logs it in one tap, then sets the help level.
  await page.goto("/");
  const section = page.getByRole("region", { name: "Ασκήσεις" });
  const tile = section.getByRole("button", { name: new RegExp(`^${EXERCISE}`) });
  await expect(tile).toContainText("0/5 αυτή την εβδομάδα");
  expect(await violations(page)).toEqual([]);
  await tile.click();
  const details = page.getByRole("dialog", { name: EXERCISE });
  await expect(details).toContainText("Αποθηκεύτηκε ✓");
  // the first tap does not assume "on their own"
  await expect(details.getByRole("radio", { name: "Με υπόδειξη" })).toBeChecked();
  await details.getByText("Με δείξιμο", { exact: true }).click();
  await expect(details.getByRole("radio", { name: "Με δείξιμο" })).toBeChecked();
  await page.mouse.click(5, 5);
  await expect(details).toHaveCount(0);
  await expect(tile).toContainText("1/5 αυτή την εβδομάδα");
  // the next tap starts from the help level used last
  await tile.click();
  await expect(
    page.getByRole("dialog", { name: EXERCISE }).getByRole("radio", { name: "Με δείξιμο" }),
  ).toBeChecked();
  await page.mouse.click(5, 5);
  await expect(tile).toContainText("2/5 αυτή την εβδομάδα");
  // and it is in the day's list under its own name
  await page.goto("/day");
  await expect(page.getByRole("main")).toContainText(EXERCISE);
  await expect(page.getByRole("main")).toContainText("Με δείξιμο");

  // A grandparent sees nothing of it until a parent shares it.
  const gp = await person(browser);
  const g = gp.page;
  await g.emulateMedia({ reducedMotion: "reduce" });
  await acceptInvite(g, grandparentUrl, "Γιαγιά");
  await expect(g).toHaveURL(/\/$/);
  await expect(g.getByRole("heading", { name: "Γεύματα" })).toBeVisible();
  await expect(g.getByRole("region", { name: "Ασκήσεις" })).toHaveCount(0);

  await page.goto("/family");
  await page.getByRole("link", { name: /Νίκος/ }).click();
  await page.getByRole("link", { name: "Στόχοι" }).click();
  await expect(page.getByText(CLINICAL)).toBeVisible();
  await page
    .getByRole("article")
    .filter({ hasText: GOAL })
    .getByRole("button", { name: "Αλλαγή" })
    .click();
  const edit = page.getByRole("dialog");
  await edit.getByText("Παππούδες", { exact: true }).click();
  await expect(edit.getByRole("checkbox", { name: "Παππούδες" })).toBeChecked();
  await edit.getByRole("button", { name: "Αποθήκευση" }).click();
  await expect(page.getByRole("article").filter({ hasText: GOAL })).toContainText("Παππούδες");

  await g.reload();
  const gTile = g
    .getByRole("region", { name: "Ασκήσεις" })
    .getByRole("button", { name: new RegExp(`^${EXERCISE}`) });
  await expect(gTile).toContainText("2/5 αυτή την εβδομάδα");
  await g.getByRole("button", { name: `Οδηγίες: ${EXERCISE}` }).click();
  await expect(g.getByRole("dialog")).toContainText("Δείξε μια εικόνα και ζήτα μια πρόταση.");
  await g.mouse.click(5, 5);
  await gTile.click();
  await g.mouse.click(5, 5);
  await expect(gTile).toContainText("3/5 αυτή την εβδομάδα");
  // never the goal: not on the screen and not in what the server sent
  await expect(g.getByText(GOAL)).toHaveCount(0);
  await expect(g.getByText(CLINICAL)).toHaveCount(0);
  const sent = await g.evaluate(async () => {
    const me = await (await fetch("/api/me")).json();
    const res = await fetch(`/api/families/${me.lastFamilyId}/care-plan`);
    return res.text();
  });
  expect(sent).not.toContain("προτάσεις 3 λέξεων");
  expect(sent).not.toContain("Περιγραφή μόνο");
  expect(JSON.parse(sent).goals).toEqual([]);

  // Taking the sharing back takes the tile away.
  await page
    .getByRole("article")
    .filter({ hasText: GOAL })
    .getByRole("button", { name: "Αλλαγή" })
    .click();
  await page.getByRole("dialog").getByText("Παππούδες", { exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("checkbox", { name: "Παππούδες" }),
  ).not.toBeChecked();
  await page.getByRole("dialog").getByRole("button", { name: "Αποθήκευση" }).click();
  await g.reload();
  await expect(g.getByRole("region", { name: "Ασκήσεις" })).toHaveCount(0);
  await spec.context.close();
  await gp.context.close();
});
