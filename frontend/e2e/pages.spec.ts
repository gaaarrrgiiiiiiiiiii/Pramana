import { expect, test, type Page } from "@playwright/test";

async function signInAssigned(page: Page, username: string, variable: string) {
  const password = process.env[variable];
  if (!password) throw new Error(`Missing assigned browser fixture ${variable}`);
  await page.goto("/login");
  await page.getByText("Sign in with assigned credentials").click();
  await page.getByLabel("Username").fill(username);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
}

test.beforeEach(async ({ page }) => {
  await page.route(/^https:\/\//, (route) => route.abort());
});

test("root, public landing page, login, and protected page redirects work", async ({ page, request }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Investigative Intelligence" })).toBeVisible();
  for (const width of [320, 768, 1440]) {
    await page.setViewportSize({ width, height: 820 });
    await expect(page.locator('img[src*="pramana-earth"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.getByRole("link", { name: "Enter demo" }).click();
  await expect(page.getByRole("heading", { name: "Demo sign-in" })).toBeVisible();
  for (const route of ["/dashboard", "/my-history", "/audit-history", "/sessions"]) {
    await page.goto(route);
    await expect(page).toHaveURL(/\/login$/);
  }
  expect((await request.get("/missing-page")).status()).toBe(404);
  expect((await request.post("/landing")).status()).toBe(405);
  expect((await request.head("/landing")).ok()).toBeTruthy();
  const release = await request.get("/release.json");
  expect(release.ok()).toBeTruthy();
  expect(await release.json()).toMatchObject({ revision: expect.any(String), apiOrigin: expect.any(String) });
});

test("assigned DGP can review statewide sessions and sign-ins", async ({ page }) => {
  await signInAssigned(page, "demo_dgp", "PRAMANA_DEMO_DGP_PASSWORD");
  await page.getByRole("link", { name: "Audit history" }).click();
  await expect(page.getByText(/Statewide demo activity/)).toBeVisible();
  await page.getByLabel("Sign-ins only").check();
  await expect(page.getByRole("cell", { name: "Signed in", exact: true }).first()).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Account" })).toBeVisible();
  await page.getByRole("link", { name: "Review statewide sessions" }).click();
  await expect(page.getByRole("heading", { name: "Statewide session review" })).toBeVisible();
});

test("Field Officer and SCRB Analyst retain different map permissions without audit access", async ({ page }) => {
  await signInAssigned(page, "demo_officer", "PRAMANA_DEMO_OFFICER_PASSWORD");
  await expect(page.getByText(/Station-only accounts cannot view area totals/)).toBeVisible();
  await page.goto("/audit-history");
  await expect(page.getByRole("region", { name: "Activity records" }).getByRole("alert"))
    .toHaveText("Audit history is available to DGP accounts only.");
  await signInAssigned(page, "demo_analyst", "PRAMANA_DEMO_ANALYST_PASSWORD");
  await expect(page.getByLabel("Reporting area").getByRole("option", { name: "Belagavi", exact: true })).toBeAttached();
  await expect(page.getByRole("link", { name: "Audit history" })).toHaveCount(0);
  await page.goto("/sessions");
  await expect(page).toHaveURL(/\/my-history$/);
});

test("responsive map distinguishes report totals from hotspots and saves the query", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/login");
  await page.getByRole("button", { name: "Continue as Inspector" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.getByPlaceholder(/Ask about the demo/).fill("Arms Act 1959 in Bengaluru in 2018");
  await page.getByPlaceholder(/Ask about the demo/).press("Enter");
  await expect(page.getByText("40 FIRs match.", { exact: true })).toBeVisible();
  await expect(page.getByText("0 of 40 reports represented by dots", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Fit hotspots" })).toBeDisabled();
  await expect(page.getByRole("region", { name: "Network graph" }).locator("canvas").first()).toBeVisible();
  await page.getByRole("button", { name: "Trends" }).click();
  await expect(page.getByRole("heading", { name: "Historical FIR reports" })).toBeVisible();
  await expect(page.getByRole("list", { name: "FIR reports by year" })).toBeVisible();
  await page.getByRole("button", { name: "FIR map" }).click();
  await expect(page.getByText("0 of 40 reports represented by dots", { exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.getByRole("link", { name: "My chats" }).click();
  await expect(page.getByRole("heading", { name: "My chats" })).toBeVisible();
  await expect(page.getByText(/ARMS ACT 1959.*2018/).first()).toBeVisible();
});
