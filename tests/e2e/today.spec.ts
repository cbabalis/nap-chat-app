// M3 and M3.1 acceptance (docs/spec/14): a tap saves on the device, then its details open.
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, inviteFromFamily, person, yesterdayAt } from "./helpers";

/** Ten minutes after waking time: breakfast is due. */
const MORNING = yesterdayAt(7, 50);

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page, name?: string) =>
  page.getByRole("dialog", name ? { name, exact: true } : {});
/** The strip above the sheet, or beside it on a wide screen. */
const tapOutside = (page: Page) => page.mouse.click(5, 5);
const button = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true });

/** What the device's database holds for activities: [own name or built-in type, deleted?]. */
const storedActivities = (page: Page) =>
  page.evaluate(async () => {
    const name = (await indexedDB.databases()).find((d) => d.name!.startsWith("cm-"))!.name!;
    return new Promise<string[]>((resolve) => {
      const open = indexedDB.open(name);
      open.onsuccess = () => {
        const all = open.result.transaction("entries").objectStore("entries").getAll();
        all.onsuccess = () =>
          resolve(
            all.result
              .filter((e) => e.tracker_key === "activity" && !e.deleted_at)
              .map((e) => e.attrs.custom?.label ?? e.attrs.type),
          );
      };
    });
  });

async function today(page: Page) {
  await page.clock.setFixedTime(MORNING);
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName("Πρωινό, προτείνεται, συνήθως 07:45");
}

/** Taps the activity tile and names one in the field. */
async function typeActivity(page: Page, name: string) {
  await tile(page, "Δραστηριότητα").click();
  const field = sheet(page, "Δραστηριότητα").getByRole("textbox", { name: "Νέα δραστηριότητα" });
  await field.fill(name);
  await field.press("Enter");
}

async function close(page: Page) {
  await button(page, "Έτοιμο").click();
  await expect(sheet(page)).toHaveCount(0);
}

test("one tap saves and opens the details; one more sets the amount", async ({ page }) => {
  await today(page);

  const ms = await page.evaluate(
    () =>
      new Promise<number>((resolve) => {
        const started = performance.now();
        const open = () =>
          !!document.querySelector("dialog[open]") &&
          !!document.querySelector('[aria-label^="Πρωινό, έγινε"]');
        new MutationObserver((_, observer) => {
          if (!open()) return;
          observer.disconnect();
          resolve(performance.now() - started);
        }).observe(document.body, { childList: true, subtree: true, attributes: true });
        document.querySelector<HTMLElement>('[aria-label^="Πρωινό"]')!.click();
      }),
  );
  expect(ms).toBeLessThan(100);

  const details = sheet(page, "Πρωινό");
  await expect(details).toContainText("07:50 · Αποθηκεύτηκε ✓");
  // no keyboard over the sheet: nothing but the sheet itself has the focus
  await expect(details).toBeFocused();
  await expect(button(page, "Διαγραφή")).toHaveCount(0);

  await details.getByText("Μισό", { exact: true }).click();
  await expect(details.getByRole("radio", { name: "Μισό" })).toBeChecked();
  await tapOutside(page);
  await expect(details).toHaveCount(0);

  await page.reload();
  await tile(page, "Πρωινό").click();
  await expect(details.getByRole("radio", { name: "Μισό" })).toBeChecked();
  // opened again later, it is deleted rather than undone
  await expect(button(page, "Διαγραφή")).toBeVisible();
  await expect(button(page, "Αναίρεση")).toHaveCount(0);
});

test("undo in the sheet takes the entry back and closes it", async ({ page }) => {
  await today(page);
  await tile(page, "Πρωινό").click();
  await button(page, "Αναίρεση").click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName("Πρωινό, προτείνεται, συνήθως 07:45");
});

test("time, food, note and delete from the sheet", async ({ page }) => {
  await today(page);
  await tile(page, "Πρωινό").click();
  const details = sheet(page, "Πρωινό");
  await details.getByText("πριν 30′").click();
  await details.getByRole("combobox", { name: "+ τροφή" }).fill("Γιαούρτι");
  await button(page, "Πρόσθεσε").click();
  await details.getByLabel("Σημείωση").fill("Με όρεξη");
  await close(page);
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName("Πρωινό, έγινε, 07:20 · Αντώνης");

  // reopening reads from the device's database, so the writes have landed before the reload
  await tile(page, "Πρωινό").click();
  await expect(details.getByLabel("Σημείωση")).toHaveValue("Με όρεξη");
  await close(page);
  await page.reload();
  await tile(page, "Πρωινό").click();
  await expect(details.getByRole("checkbox", { name: "Γιαούρτι" })).toBeChecked();

  await button(page, "Διαγραφή").click();
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName(/προτείνεται/);
  await page.getByRole("button", { name: "Αναίρεση" }).click();
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName(/έγινε/);
});

test("every tile's tap opens its details, with the usual field first", async ({ page }) => {
  await today(page);
  const firstLegend = (name: string) => sheet(page, name).locator("legend").first();

  await tile(page, "Ξύπνησε").click();
  await expect(firstLegend("Ξύπνησε")).toHaveText("Διάθεση στο ξύπνημα");
  await close(page);
  await tile(page, "Σνακ").click();
  await expect(firstLegend("Σνακ")).toHaveText("Είδος");
  await close(page);
  await tile(page, "Σνακ").click();
  await close(page);
  await expect(tile(page, "Σνακ")).toHaveAccessibleName("Σνακ, σήμερα: 2");
  await tile(page, "Ξύπνησε").click();
  // pulling the handle down closes it too, and the entry stays
  // once it has finished sliding up
  await sheet(page).evaluate((d) => Promise.all(d.getAnimations().map((a) => a.finished)));
  const handle = (await page.locator(".sheet__grab").boundingBox())!;
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 5);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2, handle.y + 200, { steps: 4 });
  await page.mouse.up();
  await expect(sheet(page)).toHaveCount(0);
  await expect(tile(page, "Ξύπνησε")).toHaveAccessibleName(/έγινε/);
});

test("holding a tile opens details, and closing saves nothing", async ({ page }) => {
  await today(page);
  await tile(page, "Πρωινό").click({ delay: 700 });
  await expect(sheet(page, "Πρωινό")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet(page)).toHaveCount(0);
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName(/προτείνεται/);

  await tile(page, "Σνακ").click({ delay: 700 });
  await sheet(page).getByText("Φρούτο").click();
  await tapOutside(page);
  await expect(tile(page, "Σνακ")).toHaveAccessibleName("Σνακ, σήμερα: 0");

  await tile(page, "Σνακ").click({ delay: 700 });
  await close(page); // "Έτοιμο" saves, and opens nothing further
  await expect(tile(page, "Σνακ")).toHaveAccessibleName("Σνακ, σήμερα: 1");

  await tile(page, "Δραστηριότητα").click({ delay: 700 });
  await expect(sheet(page).locator("legend").first()).toHaveText("Τι έκανε");
  await expect(button(page, "Έτοιμο")).toBeDisabled();
  await button(page, "Βιβλίο").click();
  await close(page);
  await expect(tile(page, "Δραστηριότητα")).toHaveAccessibleName("Δραστηριότητα, 07:50 · Βιβλίο");
});

test("an activity of your own is named once and then picked from the list", async ({ page }) => {
  await today(page);
  await typeActivity(page, "Πατίνι");
  const details = sheet(page, "Πατίνι");
  await expect(details).toContainText("Αποθηκεύτηκε ✓");
  await expect(details.locator("legend").first()).toHaveText("Διάρκεια");
  await details.getByText("30′", { exact: true }).click();
  await expect(details.getByRole("radio", { name: "30′", exact: true })).toBeChecked();
  await close(page);
  await expect(tile(page, "Δραστηριότητα")).toHaveAccessibleName("Δραστηριότητα, 07:50 · Πατίνι");

  // next time: one tap in the list
  await tile(page, "Δραστηριότητα").click();
  await button(page, "Πατίνι").click();
  await close(page);

  // typed without the accent it is the same one
  await typeActivity(page, "πατινι");
  await expect(sheet(page, "Πατίνι")).toBeVisible();
  await close(page);
  await tile(page, "Δραστηριότητα").click();
  await expect(
    sheet(page).getByRole("group", { name: "Δικές σας" }).getByRole("button"),
  ).toHaveText(["Πατίνι"]);
  await page.keyboard.press("Escape");

  // a built-in name is the built-in
  await typeActivity(page, "ποδήλατο");
  await expect(sheet(page, "Ποδήλατο")).toBeVisible();
  await close(page);
  expect((await storedActivities(page)).sort()).toEqual(["bike", "Πατίνι", "Πατίνι", "Πατίνι"]);
});

test("the owner renames an activity everywhere, and can merge two", async ({ page }) => {
  await today(page);
  for (const name of ["Πατίνι", "Πατίνι", "Σκέιτ"]) {
    await typeActivity(page, name);
    await close(page);
  }
  await typeActivity(page, "Πατίνι");

  await button(page, "Μετονομασία").click();
  const field = sheet(page).getByRole("textbox", { name: "Μετονομασία" });
  await field.fill("Ποδήλατο");
  await field.press("Enter");
  await expect(sheet(page).getByRole("alert")).toHaveText("Υπάρχει ήδη στη λίστα");
  await field.fill("Πατίνι με κράνος");
  await field.press("Enter");
  await expect(sheet(page, "Πατίνι με κράνος")).toBeVisible();
  await close(page);
  expect((await storedActivities(page)).sort()).toEqual(
    ["Πατίνι με κράνος", "Πατίνι με κράνος", "Πατίνι με κράνος", "Σκέιτ"].sort(),
  );

  await tile(page, "Δραστηριότητα").click();
  await button(page, "Σκέιτ").click();
  await button(page, "Μετονομασία").click();
  await field.fill("πατινι με κρανος");
  await field.press("Enter");
  await expect(sheet(page).getByRole("alert")).toContainText(
    "Υπάρχει ήδη «Πατίνι με κράνος». Να ενωθούν;",
  );
  await button(page, "Ένωση").click();
  await expect(sheet(page, "Πατίνι με κράνος")).toBeVisible();
  await close(page);
  expect(new Set(await storedActivities(page))).toEqual(new Set(["Πατίνι με κράνος"]));
});

test("a grandparent can add activities but not rename them", async ({ browser }) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Νίκος");
  const url = await inviteFromFamily(owner.page, "Παππούδες");

  const gran = await person(browser);
  await gran.page.clock.setFixedTime(MORNING);
  await acceptInvite(gran.page, url, "Γιαγιά");
  await typeActivity(gran.page, "Πλέξιμο");
  await expect(sheet(gran.page, "Πλέξιμο")).toBeVisible();
  await expect(button(gran.page, "Αναίρεση")).toBeVisible();
  await expect(button(gran.page, "Μετονομασία")).toHaveCount(0);

  await owner.context.close();
  await gran.context.close();
});

test("a missed meal is logged at its usual time", async ({ page }) => {
  await today(page);
  await page.clock.setFixedTime(yesterdayAt(11, 30));
  await page.reload();
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName("Πρωινό, δεν έχει καταγραφεί, πέρασε 3ώ");
  await tile(page, "Πρωινό").click();
  await expect(sheet(page, "Πρωινό")).toContainText("07:45 · Αποθηκεύτηκε ✓");
});

test("all of it works with the network off, even after reopening the app", async ({
  page,
  context,
}) => {
  await today(page);
  // the service worker has to hold the app before the network goes
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  await expect(tile(page, "Πρωινό")).toBeVisible();

  await context.setOffline(true);
  await tile(page, "Πρωινό").click();
  await close(page);
  await typeActivity(page, "Πατίνι");
  await button(page, "Μετονομασία").click();
  const field = sheet(page).getByRole("textbox", { name: "Μετονομασία" });
  await field.fill("Σκούτερ");
  await field.press("Enter");
  await expect(sheet(page, "Σκούτερ")).toBeVisible();
  await close(page);

  await page.reload();
  await expect(tile(page, "Πρωινό")).toHaveAccessibleName("Πρωινό, έγινε, 07:50 · Αντώνης");
  await expect(tile(page, "Δραστηριότητα")).toHaveAccessibleName("Δραστηριότητα, 07:50 · Σκούτερ");
  await tile(page, "Δραστηριότητα").click();
  await expect(button(page, "Σκούτερ")).toBeVisible();
});
