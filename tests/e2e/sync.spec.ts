// M4 acceptance (docs/spec/14, 06): two devices, against the real server and database.
// These run on the real clock: the devices have to agree with each other and with the server.
import { readFile } from "node:fs/promises";
import { test, expect, type Browser, type Page } from "@playwright/test";
import postgres from "postgres";
import { acceptInvite, createFamily, inviteFromFamily, person } from "./helpers";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://app:dev@127.0.0.1:54329/child_monitor";

const tile = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}(,|$)`) });
const sheet = (page: Page) => page.getByRole("dialog");
const button = (page: Page, name: string) => sheet(page).getByRole("button", { name, exact: true });
const timers = (page: Page) => page.getByRole("list", { name: "Χρονόμετρα" });
const DONE = /έγινε/;

async function close(page: Page) {
  await button(page, "Έτοιμο").click();
  await expect(sheet(page)).toHaveCount(0);
}
async function tap(page: Page, name: string) {
  await tile(page, name).click();
  await close(page);
}

/** Going to bed opens the night screen; back to Today from it. */
async function toBed(page: Page) {
  await tile(page, "Ύπνος").click();
  await expect(page).toHaveURL(/\/bedtime$/);
  await page.getByRole("button", { name: "Κλείσιμο" }).click();
  await expect(tile(page, "Ύπνος")).toHaveAccessibleName(DONE);
}

/** The owner and someone they invited, both on Today. */
async function twoDevices(browser: Browser, role: "Γονέας" | "Παππούδες" = "Γονέας") {
  const a = await person(browser);
  await createFamily(a.page, "Νίκος");
  const url = await inviteFromFamily(a.page, role);
  const b = await person(browser);
  await acceptInvite(b.page, url, "Μαρία");
  await a.page.goto("/");
  await expect(tile(a.page, "Μεσημεριανό")).toBeVisible();
  await expect(tile(b.page, "Μεσημεριανό")).toBeVisible();
  const end = async () => {
    await a.context.close();
    await b.context.close();
  };
  return { a, b, end };
}

test("one device's entry reaches the other within two seconds", async ({ browser }) => {
  const { a, b, end } = await twoDevices(browser);
  await tap(a.page, "Μεσημεριανό");
  await expect(tile(b.page, "Μεσημεριανό")).toHaveAccessibleName(DONE, { timeout: 2000 });

  // somebody else's meal: a warning before a second one
  await tile(b.page, "Μεσημεριανό").click();
  await expect(sheet(b.page)).toContainText("Μεσημεριανό υπάρχει ήδη");
  await expect(sheet(b.page)).toContainText("Το κατέγραψε: Αντώνης");
  await button(b.page, "Πρόσθεσε λεπτομέρειες σε αυτό").click();
  await expect(sheet(b.page).getByRole("radio", { name: "Πολύ" })).toBeChecked();
  await close(b.page);
  await end();
});

test("both offline: nothing is lost, and edits of one entry both survive", async ({ browser }) => {
  const { a, b, end } = await twoDevices(browser);
  await tap(a.page, "Μεσημεριανό");
  await expect(tile(b.page, "Μεσημεριανό")).toHaveAccessibleName(DONE);

  await a.context.setOffline(true);
  await b.context.setOffline(true);
  await tile(a.page, "Μεσημεριανό").click();
  await sheet(a.page).getByLabel("Σημείωση").fill("από τον Α");
  await close(a.page);
  await tap(a.page, "Ξύπνησε");
  await tile(b.page, "Μεσημεριανό").click();
  await button(b.page, "Πρόσθεσε λεπτομέρειες σε αυτό").click();
  await sheet(b.page).getByText("Μισό", { exact: true }).click();
  await close(b.page);
  await tap(b.page, "Σνακ");

  await a.context.setOffline(false);
  await b.context.setOffline(false);
  for (const page of [a.page, b.page]) {
    await expect(tile(page, "Ξύπνησε")).toHaveAccessibleName(DONE);
    await expect(tile(page, "Σνακ")).toHaveAccessibleName("Σνακ, σήμερα: 1");
  }
  await tile(a.page, "Μεσημεριανό").click();
  await expect(sheet(a.page).getByRole("radio", { name: "Μισό" })).toBeChecked();
  await expect(sheet(a.page).getByLabel("Σημείωση")).toHaveValue("από τον Α");
  await close(a.page);
  await tile(b.page, "Μεσημεριανό").click();
  await button(b.page, "Πρόσθεσε λεπτομέρειες σε αυτό").click();
  await expect(sheet(b.page).getByLabel("Σημείωση")).toHaveValue("από τον Α");
  await end();
});

test("ten entries made over three offline minutes all arrive", async ({ browser }) => {
  const { a, b, end } = await twoDevices(browser);
  await a.context.setOffline(true);
  for (let i = 0; i < 10; i++) await tap(a.page, "Σνακ");
  await expect(a.page.getByText("Δεν έχει συγχρονιστεί")).toHaveCount(0);

  // three minutes later
  await a.page.clock.setFixedTime(Date.now() + 3 * 60_000);
  await a.page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(a.page.getByText("Δεν έχει συγχρονιστεί")).toBeVisible();

  await a.context.setOffline(false);
  await expect(tile(b.page, "Σνακ")).toHaveAccessibleName("Σνακ, σήμερα: 10");
  await expect(a.page.getByText("Δεν έχει συγχρονιστεί")).toHaveCount(0);
  await end();
});

test("a removed member's unsent entries are refused and their copy wiped", async ({ browser }) => {
  const { a, b, end } = await twoDevices(browser);
  const userId = await b.page.evaluate(async () => {
    const me = (await (await fetch("/api/me")).json()) as { user: { id: string } };
    return me.user.id;
  });
  await b.context.setOffline(true);
  await tap(b.page, "Σνακ");
  // there is no screen for removing someone until M6
  const sql = postgres(DATABASE_URL, { max: 1 });
  await sql`update family_members set status = 'removed' where user_id = ${userId}`;
  await sql.end();
  await b.context.setOffline(false);

  await expect(sheet(b.page)).toContainText("Δεν έχεις πλέον πρόσβαση");
  await expect(sheet(b.page)).toContainText("1 καταγραφή δεν στάλθηκε");
  await expect(b.page).toHaveURL(/\/welcome/);
  await expect(tile(a.page, "Σνακ")).toHaveAccessibleName("Σνακ, σήμερα: 0");
  await end();
});

test("a sleep's timer shows everywhere and anyone can stop it", async ({ browser }) => {
  const { a, b, end } = await twoDevices(browser, "Παππούδες");
  await toBed(a.page);
  await expect(timers(b.page)).toContainText("Ύπνος", { timeout: 2000 });
  await b.page.goto("/family");
  await timers(b.page).getByRole("button", { name: "Τέλος" }).click();
  await expect(timers(b.page)).toHaveCount(0);
  await expect(timers(a.page)).toHaveCount(0);

  // somebody else's entry can only be looked at
  await tap(a.page, "Ξύπνησε");
  await b.page.goto("/");
  await tile(b.page, "Ξύπνησε").click();
  await expect(sheet(b.page)).toContainText("Το κατέγραψε: Αντώνης. Δεν μπορείς να το αλλάξεις.");
  await expect(sheet(b.page).getByRole("radio", { name: "Καλή", exact: true })).toBeDisabled();
  await expect(button(b.page, "Διαγραφή")).toHaveCount(0);
  await end();
});

test("waking ends the night's sleep, and undo resumes it", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await toBed(page);
  await expect(timers(page)).toContainText("Ύπνος");
  await tile(page, "Ξύπνησε").click();
  await expect(timers(page)).toHaveCount(0);
  await button(page, "Αναίρεση").click();
  await expect(timers(page)).toContainText("Ύπνος");
});

test("an activity can be timed, one at a time", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await tile(page, "Δραστηριότητα").click();
  await button(page, "Βιβλίο").click();
  await button(page, "Χρονόμετρο").click();
  await close(page);
  await expect(timers(page)).toContainText("Βιβλίο");

  await tile(page, "Δραστηριότητα").click();
  await button(page, "Μουσική").click();
  await button(page, "Χρονόμετρο").click();
  await expect(sheet(page).getByRole("alert")).toContainText("Τρέχει ήδη «Βιβλίο»");
  await button(page, "Σταμάτα το και ξεκίνα").click();
  await close(page);
  await expect(timers(page).getByRole("listitem")).toHaveCount(1);
  await expect(timers(page)).toContainText("Μουσική");
});

test("the owner downloads everything, or some days, as CSV", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await page.goto("/");
  await tap(page, "Μεσημεριανό");
  await expect(page.getByText("Δεν έχει συγχρονιστεί")).toHaveCount(0);
  await page.goto("/family");
  await page.getByRole("button", { name: "Εξαγωγή δεδομένων" }).click();

  await expect(async () => {
    const [file] = await Promise.all([
      page.waitForEvent("download", { timeout: 2000 }),
      button(page, "Λήψη CSV").click(),
    ]);
    expect(file.suggestedFilename()).toBe("routine_Nikos_all.csv");
    const text = await readFile(await file.path(), "utf8");
    expect(text.startsWith("﻿Παιδί,Ημέρα")).toBe(true);
    expect(text).toContain("Νίκος");
    expect(text).toContain("Μεσημεριανό");
  }).toPass();

  await sheet(page).getByText("Από – έως").click();
  await expect(button(page, "Λήψη CSV")).toBeDisabled();
  await sheet(page).getByLabel("Από", { exact: true }).fill("2020-01-01");
  await sheet(page).getByLabel("Έως", { exact: true }).fill("2020-01-31");
  await button(page, "Λήψη CSV").click();
  await expect(sheet(page)).toContainText("Δεν υπάρχουν καταγραφές σε αυτές τις ημέρες.");
});
