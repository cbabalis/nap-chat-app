// M6 acceptance (docs/spec/14): every row of the permission table in file 04, on the screens,
// plus live removal, leaving, and photos.
import { test, expect, type Browser, type Page } from "@playwright/test";
import { acceptInvite, createFamily, daysAgoAt, inviteFromFamily, person } from "./helpers";

/** A 2×2 red PNG, as a phone would hand over a picture. */
const PICTURE = {
  name: "p.png",
  mimeType: "image/png",
  buffer: Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==",
    "base64",
  ),
};

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => page.getByRole("button", { name, exact: true });
const link = (page: Page, name: string | RegExp) =>
  page.getByRole("main").getByRole("link", { name });
const close = async (page: Page) => {
  await sheet(page).getByRole("button", { name: "Έτοιμο", exact: true }).click();
  await expect(sheet(page)).toHaveCount(0);
};
const member = async (page: Page, name: string) => {
  await page.goto("/family");
  await link(page, new RegExp(`^${name}`)).click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
};

/** Owner Αντώνης, parent Μαρία and grandparent Γιαγιά, each on their own device. */
async function family(browser: Browser) {
  const owner = await person(browser);
  await createFamily(owner.page, "Νίκος");
  const join = async (role: "Γονέας" | "Παππούδες", name: string) => {
    const url = await inviteFromFamily(owner.page, role);
    const someone = await person(browser);
    await acceptInvite(someone.page, url, name);
    await expect(tile(someone.page, "Μεσημεριανό")).toBeVisible();
    return someone;
  };
  const parent = await join("Γονέας", "Μαρία");
  const gran = await join("Παππούδες", "Γιαγιά");
  const done = () =>
    Promise.all([owner.context.close(), parent.context.close(), gran.context.close()]);
  return { owner, parent, gran, done };
}

test("the screens offer each role what the table allows, and no more", async ({ browser }) => {
  const { owner, parent, gran, done } = await family(browser);

  // children, invites, export
  for (const [p, manages] of [
    [owner.page, true],
    [parent.page, true],
    [gran.page, false],
  ] as const) {
    await p.goto("/family");
    await expect(p.getByRole("region", { name: "Μέλη" })).toContainText("Μαρία");
    const count = manages ? 1 : 0;
    await expect(link(p, /Νίκος/)).toHaveCount(count);
    await expect(link(p, "+ Προσθήκη παιδιού")).toHaveCount(count);
    await expect(link(p, "Πρόσκληση με σύνδεσμο ή QR")).toHaveCount(count);
    await expect(button(p, "Εξαγωγή δεδομένων")).toHaveCount(count);
  }
  await gran.page.goto("/family/children/new");
  await button(gran.page, "Αποθήκευση").waitFor();
  await gran.page.getByLabel("Όνομα", { exact: true }).fill("Χ");
  await button(gran.page, "Αποθήκευση").click();
  await expect(gran.page.getByRole("alert")).toBeVisible();

  // managing members
  const remove = (p: Page) => button(p, "Αφαίρεση από την οικογένεια");
  await member(parent.page, "Αντώνης");
  await expect(remove(parent.page)).toHaveCount(0);
  await member(parent.page, "Γιαγιά");
  await expect(remove(parent.page)).toBeVisible();
  await expect(button(parent.page, "Μεταφορά διαχείρισης")).toHaveCount(0);
  await member(gran.page, "Μαρία");
  await expect(remove(gran.page)).toHaveCount(0);
  await member(owner.page, "Μαρία");
  await expect(remove(owner.page)).toBeVisible();
  await expect(button(owner.page, "Μεταφορά διαχείρισης")).toBeVisible();

  // family settings, deleting, leaving
  await owner.page.goto("/family/settings");
  await expect(owner.page.getByText("Μετάφερε πρώτα τη διαχείριση")).toBeVisible();
  await expect(button(owner.page, "Αποχώρηση από την οικογένεια")).toHaveCount(0);
  await expect(button(owner.page, "Διαγραφή οικογένειας")).toBeVisible();
  await parent.page.goto("/family/settings");
  await expect(parent.page.getByLabel("Όνομα οικογένειας")).toBeVisible();
  await expect(button(parent.page, "Διαγραφή οικογένειας")).toHaveCount(0);
  await gran.page.goto("/family/settings");
  await expect(button(gran.page, "Αποχώρηση από την οικογένεια")).toBeVisible();
  await expect(gran.page.getByLabel("Όνομα οικογένειας")).toHaveCount(0);
  await expect(gran.page.getByRole("region", { name: "Ιστορικό ασφαλείας" })).toHaveCount(0);

  // deleting a child is the owner's
  await parent.page.getByRole("link", { name: "Οικογένεια", exact: true }).click();
  await link(parent.page, /Νίκος/).click();
  await expect(button(parent.page, "Αρχειοθέτηση")).toBeVisible();
  await expect(button(parent.page, "Διαγραφή παιδιού")).toHaveCount(0);
  await done();
});

test("a grandparent sees the last seven days only, and edits their own", async ({ browser }) => {
  const { owner, gran, done } = await family(browser);
  const old = daysAgoAt(9, 13, 0);
  await owner.page.clock.setFixedTime(old);
  await owner.page.goto("/");
  await tile(owner.page, "Μεσημεριανό").click();
  await close(owner.page);
  const day = old.toISOString().slice(0, 10);
  await owner.page.goto(`/day/${day}`);
  await expect(owner.page.getByRole("main").getByRole("listitem")).toHaveCount(1);
  await gran.page.goto(`/day/${day}`);
  await expect(gran.page.getByText("Καμία καταγραφή")).toBeVisible();

  await gran.page.goto("/");
  await tile(gran.page, "Σνακ").click();
  await sheet(gran.page).getByText("Φρούτο", { exact: true }).click();
  await close(gran.page);
  await gran.page.getByRole("link", { name: "Ημέρα" }).click();
  await gran.page.getByRole("button", { name: /Σνακ · Φρούτο/ }).click();
  await expect(sheet(gran.page).getByRole("radio", { name: "Γλυκό" })).toBeEnabled();
  await sheet(gran.page).getByRole("button", { name: "Διαγραφή" }).click();
  await expect(gran.page.getByText("Διαγράφηκε")).toBeVisible();
  await done();
});

test("a removed member loses access while the app is open", async ({ browser }) => {
  const { owner, parent, done } = await family(browser);
  await parent.page.goto("/");
  await expect(tile(parent.page, "Μεσημεριανό")).toBeVisible();
  await member(owner.page, "Μαρία");
  await button(owner.page, "Αφαίρεση από την οικογένεια").click();
  await button(owner.page, "Αφαίρεση").click();
  await expect(owner.page).toHaveURL(/\/family$/);
  await expect(owner.page.getByRole("region", { name: "Μέλη" })).not.toContainText("Μαρία");

  // without anyone touching it
  await expect(parent.page).toHaveURL(/\/welcome/);
  await expect(sheet(parent.page)).toContainText("Δεν έχεις πλέον πρόσβαση");
  await done();
});

test("ownership passes to a parent, and then the former owner may leave", async ({ browser }) => {
  const { owner, parent, done } = await family(browser);
  await member(owner.page, "Μαρία");
  await button(owner.page, "Μεταφορά διαχείρισης").click();
  await button(owner.page, "Μεταφορά").click();
  await expect(owner.page.getByText("Γονέας (διαχείριση)")).toBeVisible();
  await owner.page.goto("/family/settings");
  await button(owner.page, "Αποχώρηση από την οικογένεια").click();
  await button(owner.page, "Αποχώρηση").click();
  await expect(owner.page).toHaveURL(/\/welcome/);
  await expect(sheet(owner.page)).toHaveCount(0);

  await parent.page.goto("/family/settings");
  await expect(parent.page.getByRole("region", { name: "Ιστορικό ασφαλείας" })).toContainText(
    "Μεταφορά διαχείρισης",
  );
  await button(parent.page, "Διαγραφή οικογένειας").click();
  await sheet(parent.page).getByRole("textbox").fill("Οικογένεια του/της Νίκος");
  await sheet(parent.page).getByRole("button", { name: "Διαγραφή", exact: true }).click();
  await expect(parent.page).toHaveURL(/\/welcome/);
  await done();
});

test("a member limited to one child gets 404 for the other child's photo", async ({ browser }) => {
  const { owner, gran, done } = await family(browser);
  await owner.page.goto("/family/children/new");
  await owner.page.getByLabel("Όνομα", { exact: true }).fill("Άννα");
  await button(owner.page, "Αποθήκευση").click();
  await expect(owner.page.getByRole("heading", { level: 1, name: "Άννα" })).toBeVisible();

  await owner.page.goto("/family");
  await link(owner.page, /Νίκος/).click();
  await owner.page.locator('input[type="file"]').setInputFiles(PICTURE);
  const picture = owner.page.locator(".avatar img");
  await expect(picture).toBeVisible();
  const src = (await picture.getAttribute("src"))!;
  expect((await gran.page.request.get(src)).status()).toBe(200);

  await member(owner.page, "Γιαγιά");
  await owner.page.getByRole("checkbox", { name: "Νίκος" }).uncheck({ force: true });
  await button(owner.page, "Αποθήκευση").click();
  await expect(owner.page.getByRole("status")).toBeVisible();
  expect((await gran.page.request.get(src)).status()).toBe(404);
  await done();
});

test("a photo taken offline is shown at once and reaches the others later", async ({ browser }) => {
  const { owner, parent, done } = await family(browser);
  await owner.page.goto("/");
  await expect(tile(owner.page, "Μεσημεριανό")).toBeVisible();
  await owner.context.setOffline(true);
  await tile(owner.page, "Μεσημεριανό").click();
  await sheet(owner.page).locator('input[type="file"]').setInputFiles(PICTURE);
  const shown = sheet(owner.page).getByRole("img", { name: "Φωτογραφία" });
  await expect(shown).toHaveAttribute("src", /^blob:/);
  await close(owner.page);
  await owner.context.setOffline(false);

  await parent.page.goto("/day");
  await parent.page.getByRole("button", { name: /Μεσημεριανό/ }).click();
  const theirs = sheet(parent.page).getByRole("img", { name: "Φωτογραφία" });
  await expect(theirs).toHaveAttribute("src", /\/photos\//);
  await expect
    .poll(() => theirs.evaluate((i: HTMLImageElement) => i.naturalWidth))
    .toBeGreaterThan(0);
  await done();
});

test("child settings shape Today: meals, what is logged and its order", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/family");
  await link(page, /Νίκος/).click();

  await button(page, "+ Νέο γεύμα").click();
  const meal = page.getByRole("group", { name: "Νέο γεύμα" });
  await meal.getByLabel("Όνομα γεύματος").fill("Δεύτερο πρωινό");
  await button(page, "Αποθήκευση γευμάτων").click();
  const breakfast = page.getByRole("group", { name: "Πρωινό", exact: true });
  await breakfast.getByRole("checkbox", { name: "Εμφανίζεται" }).uncheck();
  await button(page, "Αποθήκευση γευμάτων").click();
  await page.getByRole("checkbox", { name: "Σνακ" }).click();
  await expect(page.getByRole("checkbox", { name: "Σνακ" })).not.toBeChecked();
  await button(page, "Πιο πάνω: Ύπνος").click();
  await expect(button(page, "Πιο πάνω: Ύπνος")).toBeDisabled();

  await page.getByRole("link", { name: "Σήμερα" }).click();
  await expect(tile(page, "Δεύτερο πρωινό")).toBeVisible();
  await expect(tile(page, "Πρωινό")).toHaveCount(0);
  await expect(tile(page, "Σνακ")).toHaveCount(0);
});

test("the account page: quiet logging, simple mode, another device, sign out", async ({
  browser,
}) => {
  const { gran, done } = await family(browser);
  const page = gran.page;
  await page.goto("/me");
  await page.getByRole("checkbox", { name: "Λεπτομέρειες μετά από κάθε καταγραφή" }).uncheck();
  await page.getByRole("checkbox", { name: "Απλή λειτουργία" }).click();
  await expect(page.getByRole("link", { name: "Τάσεις" })).toHaveCount(0);
  await expect(page.locator("html")).toHaveClass("simple");
  await button(page, "Σύνδεση σε άλλη συσκευή").click();
  await expect(page.getByRole("status").filter({ hasText: /\d{4} \d{4}/ })).toBeVisible();
  await expect(page.getByRole("region", { name: "Συσκευές" })).toContainText("Αυτή η συσκευή");

  await page.getByRole("link", { name: "Σήμερα" }).click();
  await tile(page, "Μεσημεριανό").click();
  await expect(page.getByText("Αποθηκεύτηκε ✓")).toBeVisible();
  await expect(sheet(page)).toHaveCount(0);
  await button(page, "Αναίρεση").click();
  await expect(tile(page, "Μεσημεριανό")).not.toHaveAccessibleName(/έγινε/);

  // the enlarged sheet still fits the screen
  await tile(page, "Πρωινό").click();
  await expect(page.getByText("Αποθηκεύτηκε ✓")).toBeVisible();
  await button(page, "Λεπτομέρειες").click();
  await expect.poll(async () => (await sheet(page).boundingBox())!.y).toBeGreaterThanOrEqual(0);
  await close(page);

  // chosen dark, in a browser set to light; the current tab stays readable
  await page.goto("/me");
  await page.getByText("Σκούρα", { exact: true }).click();
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(19, 21, 29)");
  await expect(page.getByRole("link", { name: "Οικογένεια" })).not.toHaveCSS(
    "color",
    "rgb(26, 39, 102)",
  );
  await page.getByRole("link", { name: "Σήμερα" }).click();
  await expect(page.getByRole("link", { name: "Σήμερα" })).toHaveCSS("color", "rgb(159, 176, 255)");

  await page.goto("/me");
  await button(page, "Αποσύνδεση").click();
  await sheet(page).getByRole("button", { name: "Αποσύνδεση" }).click();
  await expect(page).toHaveURL(/\/welcome/);
  // nothing of the family is left on the device
  const names = await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  expect(names.filter((n) => n?.startsWith("cm-"))).toEqual([]);
  await done();
});
