import { execFileSync } from "node:child_process";
import { expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { addDays, instant, local } from "../../shared/time.ts";
import { isoWeekOf } from "../../shared/week.ts";

/** Runs the built server's CLI against the same database as the server under test. */
export function cli(...args: string[]): string {
  return execFileSync("node", ["dist/server.js", ...args], {
    env: { ...process.env, PORT: "4173" },
    encoding: "utf8",
  });
}

export const ownerLink = () => /https?:\/\/\S+\/join#\S+/.exec(cli("new-family-link"))![0];

/** A fixed wall-clock time in the past: the server refuses future entries. */
export function daysAgoAt(days: number, hour: number, minute: number): Date {
  const zone = "Europe/Athens";
  const day = addDays(local(Date.now(), zone).date, -days);
  return new Date(instant(day, hour * 60 + minute, zone));
}
export const yesterdayAt = (hour: number, minute: number) => daysAgoAt(1, hour, minute);

/** A made-up client address, standing in for what Caddy would set in production. */
function address(): string {
  const octet = () => Math.floor(Math.random() * 254) + 1;
  return `10.${octet()}.${octet()}.${octet()}`;
}

/**
 * A separate person on a separate device. Each gets its own client address, standing in for what
 * Caddy would set in production, so the per-address rate limit treats them as different people.
 */
export async function person(browser: Browser): Promise<{ context: BrowserContext; page: Page }> {
  const context = await browser.newContext({
    extraHTTPHeaders: { "x-forwarded-for": address() },
  });
  return { context, page: await context.newPage() };
}

export async function acceptInvite(page: Page, url: string, name: string): Promise<void> {
  await page.goto(url);
  await page.getByLabel("Πώς σε λένε;").fill(name);
  await page.getByRole("button", { name: "Αποδοχή" }).click();
}

/**
 * Owner link → account → child → trackers; ends on the onboarding invite step. `optional`: the
 * optional trackers to switch on, by their Greek names.
 */
export async function createFamily(
  page: Page,
  child: string,
  optional: string[] = [],
): Promise<void> {
  // or every test would share one address and meet the rate limit
  await page.setExtraHTTPHeaders({ "x-forwarded-for": address() });
  await acceptInvite(page, ownerLink(), "Αντώνης");
  await page.getByRole("link", { name: "Δημιουργία οικογένειας" }).click();
  await page.getByLabel("Όνομα", { exact: true }).fill(child);
  await page.getByLabel("Ημερομηνία γέννησης").fill("2022-05-01");
  await page.getByRole("button", { name: "Συνέχεια" }).click();
  await expect(page.getByRole("heading", { name: "Τι θέλεις να καταγράφεις;" })).toBeVisible();
  for (const name of optional) await page.getByText(name, { exact: true }).click();
  await page.getByRole("button", { name: "Συνέχεια" }).click();
  await expect(page).toHaveURL(/\/onboarding\/invite$/);
}

/** Creates an invite from the Family screen and returns its link. */
export async function inviteFromFamily(page: Page, role: "Γονέας" | "Παππούδες"): Promise<string> {
  await page.goto("/family");
  await page.getByRole("link", { name: "Πρόσκληση με σύνδεσμο ή QR" }).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByText(role, { exact: true }).click();
  await sheet.getByRole("button", { name: "Δημιουργία συνδέσμου" }).click();
  await expect(sheet.getByRole("img", { name: "Κωδικός QR της πρόσκλησης" })).toBeVisible();
  const url = await sheet.getByLabel("Σύνδεσμος").inputValue();
  await sheet.getByRole("button", { name: "Κλείσιμο" }).click();
  return url;
}

/** The ISO week ("2026-W51") of a moment, in the family's time zone. */
export function isoWeek(at: Date): string {
  return isoWeekOf(local(at.getTime(), "Europe/Athens").date);
}
