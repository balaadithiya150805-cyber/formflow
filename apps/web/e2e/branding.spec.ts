import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// Minimal valid 1x1 PNG buffer
const TINY_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  'base64',
);

async function assertAccessible(page: import('@playwright/test').Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(severe).toEqual([]);
}

test('White-Label Branding E2E: Subscribe Growth w/ Logo & Banner -> Branded Login -> Branded Sidebar & Hero -> Branding Studio update -> Applicant blocked + axe a11y', async ({
  page,
}) => {
  const suffix = Date.now().toString(36).slice(-6);
  const orgCode = `br-${suffix}`;
  const orgName = `Civic Brand ${suffix}`;
  const adminEmail = `admin+${suffix}@${orgCode}.example`;
  const adminPassword = 'StrongOrgPassword!2026';
  const initialTagline = `Digital services ${suffix}`;
  const updatedTagline = `Updated tagline ${suffix}`;

  // 1. Open /subscribe?plan=growth, fill details, upload PNG logo & hero banner, check live preview & a11y
  await page.goto('/subscribe?plan=growth');
  await expect(page.getByText(/Organisation Branding & Identity/i)).toBeVisible();

  await page.getByLabel(/Organisation name/i).fill(orgName);
  await page.getByLabel(/Organisation short code/i).fill(orgCode);
  await page.getByLabel(/Administrator name/i).fill('Brand Admin');
  await page.getByLabel(/Administrator email/i).fill(adminEmail);
  await page.getByLabel(/^Password$/i).fill(adminPassword);

  await page.locator('#sub-logo').setInputFiles({
    name: 'logo.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await page.locator('#sub-banner').setInputFiles({
    name: 'banner.png',
    mimeType: 'image/png',
    buffer: TINY_PNG,
  });
  await page.getByLabel(/Welcome tagline/i).fill(initialTagline);
  await page.getByRole('button', { name: /Select color #0B7A8C/i }).click();

  await expect(page.getByText(initialTagline)).toBeVisible();
  await assertAccessible(page);

  await page.getByRole('button', { name: /Complete simulated checkout/i }).click();
  await expect(page.getByText(/Workspace created/i)).toBeVisible();

  // 2. Navigate to /login?tenant=<orgCode> and verify custom logo & tagline render
  await page.goto(`/login?tenant=${encodeURIComponent(orgCode)}`);
  await expect(page.getByRole('heading', { name: orgName })).toBeVisible();
  await expect(page.getByText(initialTagline)).toBeVisible();
  await assertAccessible(page);

  // 3. Log in as org Admin -> verify custom logo in sidebar & hero banner on /forms
  await page.getByLabel(/Email address/i).fill(adminEmail);
  await page.getByLabel(/Password/i).fill(adminPassword);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/hub/);
  await expect(page.locator('aside img[alt="' + orgName + '"]')).toBeVisible();

  await page.goto('/forms');
  await expect(page.getByRole('heading', { name: orgName })).toBeVisible();
  await expect(page.getByText(initialTagline)).toBeVisible();
  await assertAccessible(page);

  // 4. Visit /admin/branding, update tagline, save, reload & verify persistence
  await page.getByRole('link', { name: /Branding/i }).click();
  await expect(page).toHaveURL(/\/admin\/branding/);
  await assertAccessible(page);

  await page.getByLabel(/Welcome tagline/i).fill(updatedTagline);
  await page.getByRole('button', { name: /Save branding/i }).click();
  await expect(page.getByText(/Organisation branding saved successfully/i)).toBeVisible();

  await page.reload();
  await expect(page.getByLabel(/Welcome tagline/i)).toHaveValue(updatedTagline);

  // 5. Verify Applicant user cannot see or access /admin/branding
  await page.getByRole('button', { name: /Sign out/i }).click();
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('alpha');
  await page.getByLabel(/Email address/i).fill('applicant@alpha.gov.example');
  await page.getByLabel(/Password/i).fill('DemoUser!2026');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/forms/);

  await expect(page.getByRole('link', { name: /Branding/i })).toHaveCount(0);
  await page.goto('/admin/branding');
  await expect(page).toHaveURL(/\/forms/);
});
