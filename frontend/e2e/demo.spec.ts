import { expect, test, type Page } from "@playwright/test";

async function signIn(page: Page, role: string) {
  await page.goto("/login");
  await page.getByRole("radio", { name: new RegExp(role) }).check();
  await page.getByRole("button", { name: `Continue as ${role}` }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
});

test("historical searches are bilingual and restore the map, graph, and feedback", async ({ page }) => {
  await signIn(page, "Inspector");
  const chat = page.getByRole("region", { name: "Case search" });
  const question = chat.getByPlaceholder(/Ask about the demo/);
  await question.fill("೨೦೨೪ ಬೆಂಗಳೂರಿನಲ್ಲಿ ಕಳ್ಳತನ");
  const pending = page.waitForResponse((response) => response.url().endsWith("/api/query"));
  await question.press("Enter");
  const answer = await (await pending).json();
  expect(answer.raw_data.count).toBeGreaterThan(0);
  await expect(page.getByRole("region", { name: "Hotspot map" }).getByLabel("Historical year")).toHaveValue("2024");
  await expect(page.getByRole("region", { name: "Network graph" }).locator("canvas").first()).toBeVisible();
  await expect(chat.getByText(/ಎಫ್‌ಐಆರ್ ದಾಖಲೆಗಳು/)).toBeVisible();
  await page.getByLabel("Reply language").selectOption("English");
  await expect(chat.getByText(/Theft: .*FIR reports/)).toBeVisible();
  await expect(page.getByText("Historical FIR Report", { exact: true })).toBeAttached();
  await page.getByRole("button", { name: "Helpful", exact: true }).click();
  await expect(page.getByText("recorded", { exact: true })).toBeVisible();
  await page.goto(`/dashboard?session_id=${answer.session_id}`);
  await expect(page.getByText("recorded", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Network graph" }).locator("canvas").first()).toBeVisible();
  await expect(page.getByLabel("Historical year")).toHaveValue("2024");
});

test("the application exposes no example pins or example records", async ({ page }) => {
  await signIn(page, "Inspector");
  await expect(page.getByRole("button", { name: "Example pins" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "DEMO-001" })).toHaveCount(0);
  const question = page.getByPlaceholder(/Ask about the demo/);
  await question.fill("DEMO-001");
  await question.press("Enter");
  await page.getByLabel("Reply language").selectOption("English");
  await expect(page.getByRole("region", { name: "Case search" })
    .getByText(/That example record has been removed/)).toBeVisible();
  await expect(page.getByRole("region", { name: "Network graph" }).locator("canvas")).toHaveCount(0);
});

test("roles expose progressively wider FIR coverage and DGP-only audit history", async ({ page }) => {
  for (const [role, areas] of [["Inspector", ["Bengaluru"]], ["Superintendent", ["Bengaluru", "Mysuru"]], ["DGP", null]] as const) {
    await signIn(page, role);
    const area = page.getByLabel("Reporting area");
    await expect(area.getByRole("option", { name: "Bengaluru", exact: true })).toBeAttached();
    if (areas) {
      expect((await area.getByRole("option").allTextContents()).slice(1)).toEqual(areas);
    } else await expect(area.getByRole("option", { name: "Belagavi", exact: true })).toBeAttached();
    await expect(page.getByRole("link", { name: "My chats" })).toHaveAttribute("href", "/my-history");
    if (role === "DGP") {
      await page.getByRole("link", { name: "Audit history" }).click();
      await expect(page.getByText(/Your activity only/)).toBeVisible();
      await page.getByLabel("Sign-ins only").check();
      await expect(page.getByRole("cell", { name: "Signed in", exact: true })).toBeVisible();
      await page.getByRole("link", { name: "Dashboard" }).click();
    } else {
      await expect(page.getByRole("link", { name: "Audit history" })).toHaveCount(0);
    }
    await page.getByRole("button", { name: "Switch demo role" }).click();
    await expect(page).toHaveURL(/\/login$/);
  }
});
