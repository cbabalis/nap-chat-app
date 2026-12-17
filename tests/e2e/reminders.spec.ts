// M13 acceptance (docs/spec/11, 06): turning reminders on and setting them, the one offer on
// Today, and who else has the family open. No browser here has a push service to talk to, so
// the browser's side of a subscription is stood in for; everything the server keeps is real.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import postgres from "postgres";
import { acceptInvite, createFamily, inviteFromFamily, person } from "./helpers";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://app:dev@127.0.0.1:54329/child_monitor";

/**
 * A browser that can be asked, and a push service that answers with a made-up subscription.
 * As if installed, so iPhones may have push (docs/spec/11).
 */
async function fakePush(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "standalone", { get: () => true });
    let permission: NotificationPermission =
      (localStorage.getItem("e2e.permission") as NotificationPermission) ?? "default";
    Object.defineProperty(Notification, "permission", { get: () => permission });
    Notification.requestPermission = async () => {
      permission = "granted";
      localStorage.setItem("e2e.permission", permission);
      return permission;
    };
    const made = () => {
      const endpoint = localStorage.getItem("e2e.endpoint");
      if (!endpoint) return null;
      return {
        endpoint,
        toJSON: () => ({
          endpoint,
          keys: { p256dh: "BNcRdreALRFXTkOOUHK1EtK2wtaz", auth: "tBHI" },
        }),
        unsubscribe: async () => {
          localStorage.removeItem("e2e.endpoint");
          return true;
        },
      };
    };
    PushManager.prototype.subscribe = async function () {
      localStorage.setItem(
        "e2e.endpoint",
        `https://fcm.googleapis.com/fcm/send/e2e-${Math.random().toString(36).slice(2)}`,
      );
      return made() as unknown as PushSubscription;
    };
    PushManager.prototype.getSubscription = async function () {
      return made() as unknown as PushSubscription;
    };
  });
}

const endpointOf = (page: Page) => page.evaluate(() => localStorage.getItem("e2e.endpoint"));

test("reminders are turned on in Me, set per family, and off again", async ({ browser }) => {
  const sql = postgres(DATABASE_URL, { max: 1 });
  const { context, page } = await person(browser);
  await fakePush(page);
  await createFamily(page, "Νίκος");
  await page.goto("/me");
  const section = page.getByRole("region", { name: "Ειδοποιήσεις" });
  await expect(section.getByRole("status")).toHaveText("Ανενεργές σε αυτή τη συσκευή");
  // nothing to set until this device gets them
  await expect(section.getByLabel(/Αν ξεχαστεί ένα γεύμα/)).toHaveCount(0);

  await section.getByRole("button", { name: "Ενεργοποίηση ειδοποιήσεων" }).click();
  await expect(section.getByRole("status")).toHaveText("Ενεργές σε αυτή τη συσκευή");
  const endpoint = await endpointOf(page);
  await expect
    .poll(
      async () => (await sql`select 1 from push_subscriptions where endpoint = ${endpoint}`).length,
    )
    .toBe(1);

  const meal = section.getByLabel(/Αν ξεχαστεί ένα γεύμα/);
  await expect(meal).toBeChecked();
  await expect(section.getByRole("combobox", { name: "Από", exact: true })).toHaveValue("21:00");
  await meal.uncheck();
  await section.getByRole("combobox", { name: "Έως", exact: true }).selectOption("06:30");
  const [user] = await sql`
    select u.id from users u join push_subscriptions p on p.user_id = u.id
    where p.endpoint = ${endpoint}`;
  await expect
    .poll(async () => {
      const [row] = await sql`
        select missed_meal, long_sleep, quiet_start, quiet_end from reminder_prefs
        where user_id = ${user!.id}`;
      return row && [row.missed_meal, row.long_sleep, row.quiet_start, row.quiet_end];
    })
    .toEqual([false, true, "21:00", "06:30"]);

  await page.getByLabel("Χωρίς ειδοποιήσεις τη νύχτα").uncheck();
  await expect(section.getByRole("combobox", { name: "Από", exact: true })).toHaveCount(0);
  await expect
    .poll(async () => {
      const [row] = await sql`select quiet_start from reminder_prefs where user_id = ${user!.id}`;
      return row?.quiet_start;
    })
    .toBeNull();

  // kept, after a reload too
  await page.reload();
  await expect(section.getByRole("status")).toHaveText("Ενεργές σε αυτή τη συσκευή");
  await expect(section.getByLabel(/Αν ξεχαστεί ένα γεύμα/)).not.toBeChecked();
  await expect(section.getByLabel(/Αν ο ύπνος κρατά/)).toBeChecked();

  await page.emulateMedia({ reducedMotion: "reduce" });
  const found = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(found.violations.map((v) => v.id)).toEqual([]);

  await section.getByRole("button", { name: "Απενεργοποίηση σε αυτή τη συσκευή" }).click();
  await expect(section.getByRole("status")).toHaveText("Ανενεργές σε αυτή τη συσκευή");
  await expect
    .poll(
      async () => (await sql`select 1 from push_subscriptions where endpoint = ${endpoint}`).length,
    )
    .toBe(0);
  await context.close();
  await sql.end();
});

test("Today offers reminders once, on the third day of use", async ({ browser }) => {
  const sql = postgres(DATABASE_URL, { max: 1 });
  const { context, page } = await person(browser);
  await fakePush(page);
  await createFamily(page, "Νίκος");
  await page.goto("/");
  const tile = page.getByRole("button", { name: /^Μεσημεριανό(,|$)/ });
  await expect(tile).toBeVisible();
  const card = page.getByRole("complementary", { name: "Ειδοποιήσεις" });
  // the first day: not yet
  await expect(card).toHaveCount(0);

  await page.evaluate(() =>
    localStorage.setItem("cm.usedDays", JSON.stringify(["2026-01-01", "2026-01-02"])),
  );
  await page.reload();
  await expect(card).toContainText("Θες υπενθύμιση αν ξεχαστεί κάποιο γεύμα;");
  await card.getByRole("button", { name: "Ναι" }).click();
  await expect(card).toHaveCount(0);
  const endpoint = await endpointOf(page);
  expect(endpoint).toBeTruthy();
  await expect
    .poll(
      async () => (await sql`select 1 from push_subscriptions where endpoint = ${endpoint}`).length,
    )
    .toBe(1);

  // asked once: not again, even after turning them off
  await page.goto("/me");
  await page.getByRole("button", { name: "Απενεργοποίηση σε αυτή τη συσκευή" }).click();
  await expect(page.getByRole("button", { name: "Ενεργοποίηση ειδοποιήσεων" })).toBeVisible();
  await page.goto("/");
  await expect(tile).toBeVisible();
  await expect(card).toHaveCount(0);
  await context.close();
  await sql.end();
});

test("“Όχι τώρα” puts the offer away for good", async ({ browser }) => {
  const { context, page } = await person(browser);
  await fakePush(page);
  await page.addInitScript(() => {
    if (!localStorage.getItem("cm.usedDays")) {
      localStorage.setItem("cm.usedDays", JSON.stringify(["2026-01-01", "2026-01-02"]));
    }
  });
  await createFamily(page, "Νίκος");
  await page.goto("/");
  const card = page.getByRole("complementary", { name: "Ειδοποιήσεις" });
  await card.getByRole("button", { name: "Όχι τώρα" }).click();
  await expect(card).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("button", { name: /^Μεσημεριανό(,|$)/ })).toBeVisible();
  await expect(card).toHaveCount(0);
  // the browser was never asked
  expect(await page.evaluate(() => Notification.permission)).toBe("default");
  await context.close();
});

test("each sees who else has the family open, until they leave", async ({ browser }) => {
  const a = await person(browser);
  await createFamily(a.page, "Νίκος");
  const url = await inviteFromFamily(a.page, "Γονέας");
  await a.page.goto("/");
  const here = (page: Page) => page.getByRole("status").filter({ hasText: "Εδώ τώρα" });
  // alone: nothing to say
  await expect(a.page.getByRole("button", { name: /^Μεσημεριανό(,|$)/ })).toBeVisible();
  await expect(here(a.page)).toHaveCount(0);

  const b = await person(browser);
  await acceptInvite(b.page, url, "Μαρία");
  await b.page.goto("/");
  await expect(here(b.page)).toHaveText("Εδώ τώρα: Αντώνης");
  await expect(here(a.page)).toHaveText("Εδώ τώρα: Μαρία", { timeout: 5000 });

  await b.context.close();
  await expect(here(a.page)).toHaveCount(0, { timeout: 5000 });
  await a.context.close();
});
