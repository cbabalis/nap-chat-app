// An automated accessibility pass over every screen (docs/spec/08), in both themes.
import AxeBuilder from "@axe-core/playwright";
import { test, expect, type Page } from "@playwright/test";
import { createFamily } from "./helpers";

async function problems(page: Page, where: string) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  return violations.flatMap((v) =>
    v.nodes.map((n) => `${where}: ${v.id} ${n.target.join(" ")} ${n.any[0]?.message ?? ""}`),
  );
}

for (const theme of ["light", "dark"] as const) {
  test(`no accessibility violations, ${theme}`, async ({ page }) => {
    await page.addInitScript(
      (t) => localStorage.setItem("cm.prefs", JSON.stringify({ theme: t })),
      theme,
    );
    // entry animations fade text in; measure it once it is there
    await page.emulateMedia({ reducedMotion: "reduce" });
    await createFamily(page, "Νίκος");
    const found: string[] = [];
    const visit = async (path: string) => {
      await page.goto(path);
      await expect(page.getByRole("heading").first()).toBeAttached();
      await page.waitForLoadState("networkidle").catch(() => {});
      found.push(...(await problems(page, path)));
    };

    await visit("/");
    await page.getByRole("button", { name: /^Μεσημεριανό/ }).click();
    await expect(page.getByRole("dialog")).toContainText("Αποθηκεύτηκε");
    found.push(...(await problems(page, "details sheet")));
    await page.getByRole("dialog").getByRole("button", { name: "Έτοιμο" }).click();
    await visit("/");
    await visit("/day");
    await visit("/week");
    await visit("/insights");
    await visit("/family");
    await page.getByRole("button", { name: "Εξαγωγή δεδομένων" }).click();
    await page.getByRole("dialog").getByText("Σύνοψη (PDF)").click();
    found.push(...(await problems(page, "export sheet")));
    await page.getByRole("dialog").getByRole("button", { name: "Άνοιγμα σύνοψης" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Σύνοψη · Νίκος" })).toBeVisible();
    found.push(...(await problems(page, "summary")));
    await visit("/family");
    await page
      .getByRole("main")
      .getByRole("link", { name: /Αντώνης/ })
      .click();
    await expect(page.getByRole("heading", { level: 1, name: "Αντώνης" })).toBeVisible();
    found.push(...(await problems(page, "member")));
    await visit("/family");
    await page.getByRole("main").getByRole("link", { name: /Νίκος/ }).click();
    await expect(page.getByRole("heading", { name: "Τι καταγράφεται" })).toBeVisible();
    found.push(...(await problems(page, "child")));
    await visit("/family/settings");
    await visit("/family/children/new");
    await visit("/me");
    await visit("/install");
    await visit("/");
    await page.getByRole("button", { name: /^Ύπνος/ }).click();
    await expect(page.getByRole("heading", { name: "Καληνύχτα" })).toBeVisible();
    found.push(...(await problems(page, "bedtime")));

    expect([...new Set(found)]).toEqual([]);
  });
}
