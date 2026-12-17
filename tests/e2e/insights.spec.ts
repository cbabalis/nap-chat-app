// M10 acceptance (docs/spec/14): Τάσεις answers on the device, saves questions, and is for parents.
import { test, expect, type Page } from "@playwright/test";
import { acceptInvite, createFamily, inviteFromFamily, person } from "./helpers";

/**
 * Four weeks up to yesterday, sent the way a device does: weekdays up at 07:00, breakfast all,
 * in bed 21:00–07:00; weekends breakfast little, Friday and Saturday nights 23:30–07:00.
 */
async function fourWeeks(page: Page) {
  await page.evaluate(async () => {
    const me = await (await fetch("/api/me")).json();
    const fid = me.lastFamilyId as string;
    const [child] = await (await fetch(`/api/families/${fid}/children`)).json();
    const zone = "Europe/Athens";
    const parts = (d: Date) =>
      Object.fromEntries(
        new Intl.DateTimeFormat("en-CA", {
          timeZone: zone,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
          weekday: "short",
        })
          .formatToParts(d)
          .map((p) => [p.type, p.value]),
      );
    // local wall time in Athens on the day `n` days ago, as an instant (offset worked out once)
    const at = (n: number, hh: number, mm: number) => {
      const p = parts(new Date(Date.now() - n * 86_400_000));
      const guess = Date.UTC(+p.year, +p.month - 1, +p.day, hh, mm);
      const shown = new Date(guess).toLocaleString("en-US", { timeZone: zone, hour12: false });
      const offset = new Date(shown + " UTC").getTime() - guess;
      return new Date(guess - offset).toISOString();
    };
    const clock = `${Date.now() - 5000}-0-seed`;
    const entries: object[] = [];
    const add = (tracker_key: string, start_at: string, more: object = {}) => {
      const e = {
        id: crypto.randomUUID(),
        child_id: child.id,
        tracker_key,
        slot_key: null,
        start_at,
        end_at: null,
        attrs: {},
        place: "home",
        note: null,
        deleted_at: null,
        ...more,
      } as Record<string, unknown>;
      const fields = ["start_at", "end_at", "slot_key", "place", "note", "deleted_at"];
      const attrs = Object.keys(e.attrs as object).map((k) => `attrs.${k}`);
      e.field_clock = Object.fromEntries([...fields, ...attrs].map((f) => [f, clock]));
      entries.push(e);
    };
    for (let n = 28; n >= 1; n--) {
      const day = parts(new Date(Date.now() - n * 86_400_000)).weekday;
      const weekend = day === "Sat" || day === "Sun";
      const late = day === "Fri" || day === "Sat";
      add("wake", at(n, weekend ? 8 : 7, 0));
      add("meal", at(n, 7, 45), { slot_key: "breakfast", attrs: { amount: weekend ? 1 : 4 } });
      add("sleep", at(n, late ? 23 : 21, late ? 30 : 0), { end_at: at(n - 1, 7, 0) });
    }
    for (let i = 0; i < entries.length; i += 50) {
      const res = await fetch(`/api/families/${fid}/entries/batch`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ entries: entries.slice(i, i + 50) }),
      });
      if (!res.ok) throw new Error(`seed ${res.status}`);
    }
  });
}

const blank = (page: Page, name: string) =>
  page.getByRole("button", { name: new RegExp(`^${name}:`) });
const pick = (page: Page, label: string) =>
  page.getByRole("dialog").getByRole("button", { name: label, exact: true }).click();

test("asks a question in four taps, finds a difference, and saves it", async ({ page }) => {
  await createFamily(page, "Νίκος");
  await fourWeeks(page);
  await page.goto("/insights");

  // the first default question: night sleep by day of the week
  await expect(blank(page, "Καταγραφή")).toHaveText("βραδινό ύπνο");
  const bars = page.locator(".insights__bars li");
  await expect(bars).toHaveCount(7);
  await expect(bars.first()).toContainText("Δευτέρα");
  await expect(page.locator(".insights__finding")).toContainText(/Με βάση \d+ και \d+ καταγραφές/);

  await blank(page, "Καταγραφή").click();
  await pick(page, "Πρωινό");
  await expect(blank(page, "Μέτρο")).toHaveText("μέση ποσότητα");
  await blank(page, "Ιδιότητα").click();
  await pick(page, "καθημερινή ή Σαββατοκύριακο");
  const pair = page.locator(".insights__pair");
  await expect(pair).toContainText("Καθημερινές");
  await expect(pair).toContainText("4 / 4");
  await expect(pair).toContainText("Σαββατοκύριακα");
  await expect(pair).toContainText("1 / 4");
  await expect(page.locator(".insights__finding")).toContainText(
    "«Σαββατοκύριακα»: 1 / 4, έναντι 4 / 4",
  );

  await blank(page, "Περίοδος").click();
  await pick(page, "τις τελευταίες 7 μέρες");
  await expect(page.locator(".insights__finding")).toHaveText(
    "Λίγα δεδομένα ακόμα για συμπέρασμα.",
  );

  await page.getByRole("button", { name: "Αποθήκευση ερώτησης" }).click();
  await page.getByRole("textbox", { name: "Όνομα ερώτησης" }).fill("Πρωινό Σ/Κ");
  await page.getByRole("button", { name: "Αποθήκευση", exact: true }).click();
  await page.reload();
  await page.getByRole("button", { name: "Πρωινό Σ/Κ", exact: true }).click();
  await expect(blank(page, "Περίοδος")).toHaveText("τις τελευταίες 7 μέρες");
  await page.getByRole("button", { name: "Διαγραφή «Πρωινό Σ/Κ»" }).click();
  await expect(page.getByRole("button", { name: "Πρωινό Σ/Κ", exact: true })).toHaveCount(0);

  // the week view says the same kind of thing under its grid
  await page.goto("/week");
  await expect(page.locator(".insights__finding")).toContainText("Με βάση");
});

test("insights and the week view are for parents, not grandparents", async ({ page, browser }) => {
  await createFamily(page, "Νίκος");
  const link = await inviteFromFamily(page, "Παππούδες");
  const gran = await person(browser);
  await acceptInvite(gran.page, link, "Γιαγιά");
  await gran.page.goto("/day");
  await expect(gran.page.getByRole("link", { name: "Τάσεις" })).toHaveCount(0);
  await expect(gran.page.getByRole("link", { name: "Εβδομάδα" })).toHaveCount(0);
  await gran.page.goto("/insights");
  await expect(
    gran.page.getByText("Οι Τάσεις είναι για τους γονείς της οικογένειας."),
  ).toBeVisible();
  await gran.page.goto("/week");
  await expect(gran.page).toHaveURL(/\/day$/);
  await gran.context.close();
});
