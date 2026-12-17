// M8 acceptance (docs/spec/14): the optional trackers and day tags.
import { test, expect, type Page } from "@playwright/test";
import { createFamily, yesterdayAt } from "./helpers";

const MORNING = yesterdayAt(8, 0);
const OPTIONAL = ["Διάθεση", "Ξεκούραση", "Τουαλέτα", "Δόντια", "Υγεία", "Νερό"];

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page, name?: string) =>
  page.getByRole("dialog", name ? { name, exact: true } : {});
const button = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true });

async function close(page: Page) {
  await button(page, "Έτοιμο").click();
  await expect(sheet(page)).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await page.clock.setFixedTime(MORNING);
  await createFamily(page, "Νίκος", OPTIONAL);
  await page.goto("/");
  await expect(tile(page, "Νερό")).toBeVisible();
});

test("mood saves from its faces; teeth know the time of day; water just counts", async ({
  page,
}) => {
  await tile(page, "Διάθεση").click();
  await sheet(page, "Διάθεση").getByRole("button", { name: "Καλή", exact: true }).click();
  await expect(sheet(page, "Διάθεση")).toContainText("08:00 · Αποθηκεύτηκε ✓");
  await expect(sheet(page).getByRole("radio", { name: "Καλή", exact: true })).toBeChecked();
  await close(page);
  await expect(tile(page, "Διάθεση")).toHaveAccessibleName(/08:00 · Καλή/);

  await tile(page, "Δόντια").click();
  await expect(sheet(page, "Δόντια").getByRole("radio", { name: "Πρωί" })).toBeChecked();
  await close(page);
  await expect(tile(page, "Δόντια")).toHaveAccessibleName(/^Δόντια, έγινε, Πρωί/);

  // a glass is counted, not described: no sheet, just the toast
  await tile(page, "Νερό").click();
  await expect(page.getByRole("status").filter({ hasText: "Αποθηκεύτηκε" })).toBeVisible();
  await tile(page, "Νερό").click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(tile(page, "Νερό")).toHaveAccessibleName(/σήμερα: 2 ποτήρια/);

  await tile(page, "Τουαλέτα").click();
  await sheet(page, "Τουαλέτα").getByText("Κακά", { exact: true }).click();
  await close(page);
  await expect(tile(page, "Τουαλέτα")).toHaveAccessibleName(/σήμερα: 1/);

  // a rest runs until someone stops it
  await tile(page, "Ξεκούραση").click();
  await close(page);
  await expect(tile(page, "Ξεκούραση")).toHaveAccessibleName(/από 08:00/);
  await page.clock.setFixedTime(yesterdayAt(9, 10));
  await tile(page, "Ξεκούραση").click();
  await button(page, "Τέλος").click();
  await close(page);
  await expect(tile(page, "Ξεκούραση")).toHaveAccessibleName(/08:00–09:10/);
});

test("a fever offers to tag the day sick, and the day shows it", async ({ page }) => {
  await tile(page, "Υγεία").click();
  const health = sheet(page, "Υγεία");
  await expect(health.getByLabel("Θερμοκρασία (°C)")).toHaveCount(0);
  await health.getByText("Πυρετός", { exact: true }).click();
  const temp = health.getByLabel("Θερμοκρασία (°C)");
  await temp.fill("38,6");
  await temp.press("Enter");
  const medicine = health.getByRole("textbox", { name: "Φάρμακο" });
  await medicine.fill("Depon");
  await medicine.blur();

  await expect(health).toContainText("Να σημειωθεί η μέρα ως «Άρρωστος/η»;");
  await button(page, "Ναι").click();
  await expect(health.getByRole("checkbox", { name: "Άρρωστος/η" })).toBeChecked();
  await expect(health).not.toContainText("Να σημειωθεί");
  await close(page);

  await page.goto("/day");
  await expect(page.getByRole("checkbox", { name: "Άρρωστος/η" })).toBeChecked();
  await expect(page.getByText("Υγεία · Πυρετός · 38.6 °C · Depon")).toBeVisible();
  // a tag can also go on, or off, from the day itself
  await page.getByText("Ταξίδι", { exact: true }).click();
  await page.getByText("Άρρωστος/η", { exact: true }).click();
  // shown once it is stored on the device
  await expect(page.getByRole("checkbox", { name: "Άρρωστος/η" })).not.toBeChecked();
  await page.reload();
  await expect(page.getByRole("checkbox", { name: "Ταξίδι" })).toBeChecked();
  await expect(page.getByRole("checkbox", { name: "Άρρωστος/η" })).not.toBeChecked();
});

test("the optional trackers can be switched on later in the child's settings", async ({ page }) => {
  await page.goto("/family");
  await page.getByRole("link", { name: /Νίκος/ }).click();
  const water = page.getByRole("checkbox", { name: "Νερό", exact: true });
  await expect(water).toBeChecked();
  await page.getByText("Νερό", { exact: true }).click();
  await expect(water).not.toBeChecked();
  await page.goto("/");
  await expect(tile(page, "Δόντια")).toBeVisible();
  await expect(tile(page, "Νερό")).toHaveCount(0);
});
