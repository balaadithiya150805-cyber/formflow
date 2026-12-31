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

test('Super Admin E2E: Role guards -> KPIs -> Org plan override -> Suspend/Activate -> Service Request review + axe a11y', async ({
  page,
}) => {
  const suffix = Date.now().toString(36).slice(-6);
  const orgCode = `sa-${suffix}`;
  const adminEmail = `admin+${suffix}@${orgCode}.example`;
  const adminPassword = 'StrongOrgPassword!2026';
  const reqTitle = `SA Digitization ${suffix}`;

  // 1. tenant_admin and applicant cannot see or access /super-admin
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('alpha');
  await page.getByLabel(/Email address/i).fill('admin@alpha.gov.example');
  await page.getByLabel(/Password/i).fill('DemoUser!2026');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/hub/);
  await expect(page.getByRole('link', { name: /Platform Admin/i })).toHaveCount(0);
  await page.goto('/super-admin');
  await expect(page).toHaveURL(/\/forms/);
  await page.getByRole('button', { name: /Sign out/i }).click();

  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('alpha');
  await page.getByLabel(/Email address/i).fill('applicant@alpha.gov.example');
  await page.getByLabel(/Password/i).fill('DemoUser!2026');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/forms/);
  await page.goto('/super-admin');
  await expect(page).toHaveURL(/\/forms/);
  await page.getByRole('button', { name: /Sign out/i }).click();

  // 2. Create a fresh org on Starter and submit a Managed Service request
  await page.goto('/subscribe?plan=starter');
  await page.getByLabel(/Organisation name/i).fill(`SA Test Org ${suffix}`);
  await page.getByLabel(/Organisation short code/i).fill(orgCode);
  await page.getByLabel(/Administrator name/i).fill('SA Test Admin');
  await page.getByLabel(/Administrator email/i).fill(adminEmail);
  await page.getByLabel(/^Password$/i).fill(adminPassword);
  await page.getByRole('button', { name: /Activate free workspace/i }).click();
  await expect(page.getByText(/Workspace created/i)).toBeVisible();

  await page.getByRole('link', { name: /Go to Login/i }).click();
  await page.getByLabel(/Department code/i).fill(orgCode);
  await page.getByLabel(/Email address/i).fill(adminEmail);
  await page.getByLabel(/Password/i).fill(adminPassword);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/hub/);

  await page.goto('/admin/billing');
  await page.getByLabel(/Request title/i).fill(reqTitle);
  await page.getByLabel(/Details/i).fill('Requesting onboarding setup for E2E verification.');
  await page.getByRole('button', { name: /Submit request/i }).click();
  await expect(page.getByText(/Your managed service request has been submitted/i)).toBeVisible();
  await page.getByRole('button', { name: /Sign out/i }).click();

  // 3. Sign in as super_admin -> lands on /super-admin
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('platform');
  await page.getByLabel(/Email address/i).fill('superadmin@formflow.io');
  await page.getByLabel(/Password/i).fill('DemoUser!2026');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).toHaveURL(/\/super-admin/);

  // Overview KPIs + a11y
  await expect(page.getByText(/Total Organisations/i)).toBeVisible();
  await expect(page.getByText(/Total Revenue/i)).toBeVisible();
  await assertAccessible(page);

  // Organisations tab: locate alpha, beta, and fresh org
  await page.getByRole('tab', { name: /Organisations/i }).click();
  await expect(page.getByText('alpha', { exact: true })).toBeVisible();
  await expect(page.getByText('beta', { exact: true })).toBeVisible();
  await assertAccessible(page);

  await page.getByRole('searchbox', { name: /Search organisations/i }).fill(orgCode);
  const row = page.locator('tbody tr', { hasText: orgCode });
  await expect(row).toBeVisible();

  // Override Starter -> Growth
  await row.getByRole('button', { name: /Change Plan/i }).click();
  await page.getByLabel(/^Plan$/i).selectOption('growth');
  await page.getByRole('button', { name: /Apply plan/i }).click();
  await expect(page.getByText(/Organisation plan updated successfully/i)).toBeVisible();
  await expect(row.getByText('Growth')).toBeVisible();

  // Suspend -> verify suspended badge -> Re-activate
  await row.getByRole('button', { name: /Suspend/i }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Suspend/i }).click();
  await expect(page.getByText(/Organisation suspended/i)).toBeVisible();
  await expect(row.getByText('suspended')).toBeVisible();

  await row.getByRole('button', { name: /Activate/i }).click();
  await page.getByRole('dialog').getByRole('button', { name: /Activate/i }).click();
  await expect(page.getByText(/Organisation activated/i)).toBeVisible();
  await expect(row.getByText('active')).toBeVisible();

  // Subscription Plans tab: open Edit Plan modal and close cleanly
  await page.getByRole('tab', { name: /Subscription Plans/i }).click();
  await expect(page.getByRole('heading', { name: 'Starter' })).toBeVisible();
  await assertAccessible(page);
  await page.getByRole('button', { name: /Edit Plan/i }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: /Cancel/i }).last().click();

  // Service Requests tab: update status & admin note, verify persistence on reload
  await page.getByRole('tab', { name: /Service Requests/i }).click();
  const srCard = page.locator('article', { hasText: reqTitle });
  await expect(srCard).toBeVisible();
  await assertAccessible(page);

  await srCard.getByLabel(/Status/i).selectOption('in_review');
  await srCard.getByLabel(/Admin notes/i).fill('Assigned to onboarding team');
  await srCard.getByRole('button', { name: /Save/i }).click();
  await expect(page.getByText(/Service request updated/i)).toBeVisible();

  await page.reload();
  await page.getByRole('tab', { name: /Service Requests/i }).click();
  const srCardAfter = page.locator('article', { hasText: reqTitle });
  await expect(srCardAfter.getByLabel(/Status/i)).toHaveValue('in_review');
  await expect(srCardAfter.getByLabel(/Admin notes/i)).toHaveValue('Assigned to onboarding team');
});
