// M17 (docs/spec/16): a parent turns on the speech pack and logs a new word; the speech
// therapist sees it, and not the behaviour pack's; the parent asks a question, the therapist's
// next note answers it and appears in the parents' day. A new food is logged from the meal.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, inviteFromFamily, person } from "./helpers";

const violations = async (page: Page) =>
  (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations.map(
    (v) => `${v.id} ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`,
  );
const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page) => page.getByRole("dialog");

async function invite(page: Page, field: "Λογοθεραπεία" | "Εργοθεραπεία"): Promise<string> {
  await page.goto("/family/care");
  await page.getByRole("link", { name: "Πρόσκληση ειδικού" }).click();
  const s = page.getByRole("dialog");
  await s.getByRole("group", { name: "Ειδικότητα" }).getByText(field, { exact: true }).click();
  await s.getByLabel("Τίτλος, π.χ. Λογοθεραπεύτρια").fill("Ειδικός");
  await s.getByRole("checkbox", { name: /Συμφωνώ να βλέπει/ }).check();
  await s.getByRole("button", { name: "Δημιουργία συνδέσμου" }).click();
  const url = await s.getByLabel("Σύνδεσμος").inputValue();
  await s.getByRole("button", { name: "Κλείσιμο" }).click();
  return url;
}

async function packOn(page: Page, name: string) {
  await page.goto("/family/trackers");
  await page.getByRole("button", { name: `Άνοιξε: ${name}` }).click();
  await expect(page.getByRole("button", { name: `Κλείσε: ${name}` })).toBeVisible();
}

test.setTimeout(120_000);

test("a pack, a question, a note: parents and speech therapist", async ({ page, browser }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await createFamily(page, "Νίκος");
  const url = await invite(page, "Λογοθεραπεία");

  await packOn(page, "Λόγος");
  await packOn(page, "Συμπεριφορά");
  expect(await violations(page)).toEqual([]);
  // the pack's trackers are not in the family's own list
  await expect(page.getByRole("link", { name: /Νέα λέξη/ })).toHaveCount(0);

  // a parent logs a word and a hard moment from Today
  await page.goto("/");
  await tile(page, "Νέα λέξη").click();
  await expect(sheet(page)).toContainText("Αποθηκεύτηκε ✓");
  await sheet(page).getByLabel("Λέξη").fill("μπαλόνι");
  await sheet(page).getByRole("button", { name: "Έτοιμο" }).click();
  await tile(page, "Δύσκολη στιγμή").click();
  await expect(sheet(page)).toContainText("Αποθηκεύτηκε ✓");
  await sheet(page).getByRole("button", { name: "Έτοιμο" }).click();

  // the therapist sees the word, not the hard moment
  const spec = await person(browser);
  const s = spec.page;
  await s.emulateMedia({ reducedMotion: "reduce" });
  await acceptInvite(s, url, "Μαρία Λ.");
  await s.getByRole("link", { name: /Νίκος/ }).click();
  const seen = s.getByRole("region", { name: "Παρατηρήσεις από την οικογένεια" });
  await expect(seen).toContainText("Νέα λέξη");
  await expect(seen).toContainText("μπαλόνι");
  await expect(seen).not.toContainText("Δύσκολη στιγμή");
  expect(await violations(s)).toEqual([]);

  // a parent asks a question for the next session
  await page.goto("/family");
  await page.getByRole("link", { name: /Νίκος/ }).click();
  await page.getByRole("link", { name: "Στόχοι" }).click();
  const notes = page.getByRole("region", { name: "Συνεδρίες" });
  await expect(notes).toContainText("Δεν υπάρχουν σημειώσεις συνεδριών ακόμα.");
  await notes.getByRole("button", { name: "Ερώτηση για την επόμενη συνεδρία" }).click();
  await sheet(page).getByLabel("Η ερώτησή σου").fill("Να ξεκινήσουμε τις εικόνες;");
  await sheet(page).getByRole("button", { name: "Στείλε" }).click();
  await expect(
    page.getByRole("article", { name: "Ερωτήσεις για την επόμενη συνεδρία" }),
  ).toContainText("Να ξεκινήσουμε τις εικόνες;");

  // the therapist reads it, then writes the note, which answers it
  await s.reload();
  const open = s.getByRole("article", { name: "Ερωτήσεις για την επόμενη συνεδρία" });
  await expect(open).toContainText("Να ξεκινήσουμε τις εικόνες;");
  await s.getByRole("button", { name: "Νέα σημείωση συνεδρίας" }).click();
  await sheet(s).getByLabel("Για το σπίτι").fill("Ένα βιβλίο με εικόνες κάθε βράδυ.");
  expect(await violations(s)).toEqual([]);
  await sheet(s).getByRole("button", { name: "Αποθήκευση" }).click();
  await expect(s.getByRole("region", { name: "Συνεδρίες" })).toContainText(
    "Ένα βιβλίο με εικόνες κάθε βράδυ.",
  );
  await expect(open).toHaveCount(0);

  // the parents read it, the question is answered, and the note is in the day
  await page.reload();
  await expect(page.getByRole("region", { name: "Συνεδρίες" })).toContainText(
    "Ένα βιβλίο με εικόνες κάθε βράδυ.",
  );
  await expect(
    page.getByRole("article", { name: "Ερωτήσεις για την επόμενη συνεδρία" }),
  ).toHaveCount(0);
  await page.goto("/day");
  await expect(page.getByRole("article", { name: "Σημείωση συνεδρίας" })).toContainText(
    "Συνεδρία Λογοθεραπεία · σημείωση από Μαρία Λ.",
  );
  expect(await violations(page)).toEqual([]);

  // a pack's tracker can be asked about in the insights
  await page.goto("/insights");
  await page.getByRole("button", { name: /Καταγραφή:/ }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Δύσκολη στιγμή" }),
  ).toBeVisible();
});

test("a new food from the meal, and a grandparent has none of it", async ({ page, browser }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await createFamily(page, "Νίκος");
  const grandparentUrl = await inviteFromFamily(page, "Παππούδες");
  await packOn(page, "Εργοθεραπεία");

  await page.goto("/");
  await tile(page, "Πρωινό").click();
  await expect(sheet(page)).toContainText("Αποθηκεύτηκε ✓");
  await sheet(page).getByRole("button", { name: "Νέα τροφή;" }).click();
  await sheet(page).getByLabel("Ποια τροφή").fill("μπρόκολο");
  await sheet(page).getByText("Μύρισε", { exact: true }).click();
  await sheet(page).getByRole("button", { name: "Καταγραφή" }).click();
  await expect(sheet(page)).toContainText("Καταγράφηκε στη Νέα τροφή.");
  await page.mouse.click(5, 5);
  await page.goto("/day");
  await expect(page.getByRole("main")).toContainText("Νέα τροφή");
  await expect(page.getByRole("main")).toContainText("μπρόκολο");

  const gp = await person(browser);
  const g = gp.page;
  await g.emulateMedia({ reducedMotion: "reduce" });
  await acceptInvite(g, grandparentUrl, "Γιαγιά");
  await expect(g.getByRole("heading", { name: "Γεύματα" })).toBeVisible();
  await expect(tile(g, "Νέα τροφή")).toHaveCount(0);
  await tile(g, "Πρωινό").click();
  await expect(sheet(g).getByRole("button", { name: "Νέα τροφή;" })).toHaveCount(0);
  await g.mouse.click(5, 5);
  await g.goto("/day");
  await expect(g.getByRole("main")).not.toContainText("μπρόκολο");
});
