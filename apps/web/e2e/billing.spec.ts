import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

async function assertAccessible(page: import('@playwright/test').Page) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(severe).toEqual([]);
}

test('Billing & SaaS E2E: Pricing -> Self-serve Subscribe -> Admin Billing Upgrade -> Service Request -> Applicant blocked + axe a11y', async ({
  page,
}) => {
  const suffix = Date.now().toString(36).slice(-6);
  const orgCode = `org-${suffix}`;
  const adminEmail = `admin+${suffix}@${orgCode}.example`;
  const adminPassword = 'StrongOrgPassword!2026';

  // 1. Navigate from /login to /pricing, verify all 3 plans & a11y
  await page.goto('/login');
  await page.getByRole('link', { name: /New organisation\? View plans & subscribe/i }).click();
  await expect(page).toHaveURL(/\/pricing/);

  await expect(page.getByRole('heading', { name: 'Starter' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Growth' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Enterprise' })).toBeVisible();
  await assertAccessible(page);

  // 2. Click Get started on Starter -> /subscribe?plan=starter
  await page.getByRole('link', { name: /Get started/i }).first().click();
  await expect(page).toHaveURL(/\/subscribe\?plan=starter/);
  await assertAccessible(page);

  // Fill self-serve onboarding form
  await page.getByLabel(/Organisation name/i).fill(`Test Org ${suffix}`);
  await page.getByLabel(/Organisation short code/i).fill(orgCode);
  await page.getByLabel(/Administrator name/i).fill('Asha Admin');
  await page.getByLabel(/Administrator email/i).fill(adminEmail);
  await page.getByLabel(/^Password$/i).fill(adminPassword);
  await page.getByRole('button', { name: /Activate free workspace/i }).click();

  await expect(page.getByText(/Workspace created/i)).toBeVisible();
  await expect(page.getByText(/FF-\d{4}-\d{4}/)).toBeVisible();

  // 3. Log in as the newly provisioned organisation Admin
  await page.getByRole('link', { name: /Go to Login/i }).click();
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel(/Department code/i).fill(orgCode);
  await page.getByLabel(/Email address/i).fill(adminEmail);
  await page.getByLabel(/Password/i).fill(adminPassword);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/hub/);

  // 4. Open /admin/billing via sidebar, verify Starter plan & invoice
  await page.getByRole('link', { name: /Billing & Plan/i }).click();
  await expect(page).toHaveURL(/\/admin\/billing/);
  await expect(page.getByText(/0 \/ 3/)).toBeVisible();
  await expect(page.getByText(/0 \/ 200/)).toBeVisible();
  await assertAccessible(page);

  // 5. Upgrade from Starter to Growth via simulated checkout modal
  await page.getByRole('button', { name: /Switch to Growth/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name: /Confirm & update/i }).click();
  await expect(page.getByText(/Plan updated to Growth/i)).toBeVisible();
  await expect(page.getByText(/0 \/ 25/)).toBeVisible();

  // Verify 2 invoice rows exist (initial Starter + Growth upgrade)
  const invoiceRows = page.locator('table').last().locator('tbody tr');
  await expect(invoiceRows).toHaveCount(2);

  // 6. Submit a Managed Service request
  await page.getByLabel(/Request title/i).fill('Digitize 4 intake forms');
  await page.getByLabel(/Details/i).fill('Need help converting 4 PDF intake forms with 2 approval levels.');
  await page.getByRole('button', { name: /Submit request/i }).click();
  await expect(page.getByText(/Your managed service request has been submitted/i)).toBeVisible();
  await expect(page.getByText('Digitize 4 intake forms')).toBeVisible();

  // 7. Sign out and verify Applicant cannot see or access /admin/billing
  await page.getByRole('button', { name: /Sign out/i }).click();
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('alpha');
  await page.getByLabel(/Email address/i).fill('applicant@alpha.gov.example');
  await page.getByLabel(/Password/i).fill('DemoUser!2026');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/forms/);

  await expect(page.getByRole('link', { name: /Billing & Plan/i })).toHaveCount(0);
  await page.goto('/admin/billing');
  await expect(page).toHaveURL(/\/forms/);
});
