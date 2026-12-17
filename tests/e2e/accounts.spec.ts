// M2 acceptance (docs/spec/14), against the real built server.
import { test, expect } from "@playwright/test";
import postgres from "postgres";
import { acceptInvite, cli, createFamily, inviteFromFamily, person } from "./helpers";

const DATABASE_URL = process.env.DATABASE_URL ?? "postgres://app:dev@127.0.0.1:54329/child_monitor";
const INVALID = "Η πρόσκληση δεν ισχύει πια. Ζήτα νέα.";

test("owner link → family and child → a parent joins the same Today", async ({ browser }) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Νίκος");
  await owner.page.getByRole("button", { name: "Γονέας", exact: true }).click();
  await expect(owner.page.getByRole("img", { name: "Κωδικός QR της πρόσκλησης" })).toBeVisible();
  const url = await owner.page.getByLabel("Σύνδεσμος").inputValue();
  await owner.page.getByRole("link", { name: "Τέλος, πάμε!" }).click();
  await expect(owner.page.getByText("Νίκος", { exact: true })).toBeVisible();

  const parent = await person(browser);
  await parent.page.goto(url);
  await expect(parent.page.getByRole("heading", { name: "Πρόσκληση από Αντώνης" })).toBeVisible();
  await parent.page.getByLabel("Πώς σε λένε;").fill("Μαρία");
  await parent.page.getByRole("button", { name: "Αποδοχή" }).click();
  await expect(parent.page.getByRole("heading", { name: "Σήμερα" })).toBeVisible();
  await expect(parent.page.getByText("Νίκος", { exact: true })).toBeVisible();

  await parent.page.goto("/family");
  await expect(parent.page.getByText("Αντώνης")).toBeVisible();
  await expect(parent.page.getByText("Μαρία (Εσύ)")).toBeVisible();

  await owner.context.close();
  await parent.context.close();
});

test("a grandparent invite carries the 7-day history window", async ({ browser }) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Ελένη");
  const url = await inviteFromFamily(owner.page, "Παππούδες");

  const gran = await person(browser);
  await acceptInvite(gran.page, url, "Γιαγιά");
  await expect(gran.page.getByRole("heading", { name: "Σήμερα" })).toBeVisible();
  await gran.page.goto("/family");
  await expect(gran.page.getByText("Παππούδες · βλέπει 7 μέρες")).toBeVisible();
  // no way to invite others, on screen or through the API
  await expect(gran.page.getByRole("link", { name: "Πρόσκληση με σύνδεσμο ή QR" })).toHaveCount(0);
  const me = await (await gran.context.request.get("/api/me")).json();
  const res = await gran.context.request.get(`/api/families/${me.lastFamilyId}/invites`);
  expect(res.status()).toBe(403);

  await owner.context.close();
  await gran.context.close();
});

test("used, expired and revoked invites all give the same error", async ({ browser }) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Άρης");

  const used = await inviteFromFamily(owner.page, "Γονέας");
  const first = await person(browser);
  await acceptInvite(first.page, used, "Πρώτος");
  await expect(first.page.getByRole("heading", { name: "Σήμερα" })).toBeVisible();

  const expired = await inviteFromFamily(owner.page, "Γονέας");
  const sql = postgres(DATABASE_URL, { max: 1 });
  const me = await (await owner.context.request.get("/api/me")).json();
  await sql`update invites set expires_at = now() - interval '1 minute'
            where family_id = ${me.lastFamilyId} and used_at is null`;
  await sql.end();

  const revoked = await inviteFromFamily(owner.page, "Παππούδες");
  await owner.page.getByRole("button", { name: "Ανάκληση" }).click();
  await expect(owner.page.getByText("Καμία εκκρεμής πρόσκληση.")).toBeVisible();

  for (const url of [used, expired, revoked]) {
    const late = await person(browser);
    await late.page.goto(url);
    await expect(late.page.getByRole("alert")).toHaveText(INVALID);
    await late.context.close();
  }
  await owner.context.close();
  await first.context.close();
});

test("of two concurrent accepts of one invite, exactly one succeeds", async ({
  browser,
  baseURL,
}) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Ζωή");
  const token = (await inviteFromFamily(owner.page, "Γονέας")).split("#")[1];

  const people = await Promise.all([person(browser), person(browser)]);
  const answers = await Promise.all(
    people.map((p, i) =>
      p.context.request.post("/api/invites/accept", {
        headers: { origin: baseURL! },
        data: { token, name: `Άτομο ${i}` },
      }),
    ),
  );
  expect(answers.map((a) => a.status()).sort()).toEqual([200, 410]);

  for (const p of [owner, ...people]) await p.context.close();
});

test("a sign-in code works once, on a fresh device", async ({ browser }) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Πέτρος");
  const me = await (await owner.context.request.get("/api/me")).json();
  const code = /\d{4} \d{4}/.exec(cli("signin-code", "--user", me.user.id))![0];

  const signIn = async () => {
    const device = await person(browser);
    await device.page.goto("/signin?redirect=%2Ffamily");
    await device.page.getByLabel("Κωδικός 8 ψηφίων").fill(code);
    await device.page.getByRole("button", { name: "Σύνδεση" }).click();
    return device;
  };

  const second = await signIn();
  await expect(second.page).toHaveURL(/\/family$/);
  await expect(second.page.getByText("Αντώνης (Εσύ)")).toBeVisible();

  const third = await signIn();
  await expect(third.page.getByRole("alert")).toHaveText("Ο κωδικός δεν είναι σωστός ή έληξε.");

  for (const p of [owner, second, third]) await p.context.close();
});

test("signing in never redirects to another site (SEC-08)", async ({ browser, baseURL }) => {
  const owner = await person(browser);
  await createFamily(owner.page, "Ίρις");

  for (const target of ["//evil.example", "https://evil.example", "/\\evil.example"]) {
    const redirect = encodeURIComponent(target);
    // already signed in
    await owner.page.goto(`/welcome?redirect=${redirect}`);
    await expect(owner.page).toHaveURL(`${baseURL}/`);
    // signing in
    const me = await (await owner.context.request.get("/api/me")).json();
    const code = /\d{4} \d{4}/.exec(cli("signin-code", "--user", me.user.id))![0];
    const device = await person(browser);
    await device.page.goto(`/signin?redirect=${redirect}`);
    await device.page.getByLabel("Κωδικός 8 ψηφίων").fill(code);
    await device.page.getByRole("button", { name: "Σύνδεση" }).click();
    await expect(device.page).toHaveURL(`${baseURL}/`);
    await device.context.close();
  }
  await owner.context.close();
});

test("signed out, app screens lead to the welcome screen and back again", async ({ page }) => {
  await page.goto("/family");
  await expect(page).toHaveURL(/\/welcome\?redirect=%2Ffamily$/);
  await page.getByRole("link", { name: "Έχω κωδικό σύνδεσης" }).click();
  await expect(page).toHaveURL(/\/signin\?redirect=%2Ffamily$/);
});
