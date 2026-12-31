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

async function loginAsAdmin(page: import('@playwright/test').Page) {
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('alpha');
  await page.getByLabel(/Email address/i).fill('admin@alpha.gov.example');
  await page.getByLabel(/Password/i).fill('DemoUser!2026');
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('Sector 2 Form Studio E2E: build -> reorder -> Live Preview -> Translations -> Workflow -> Data Model & Changes -> Publish + axe a11y', async ({
  page,
}) => {
  const formCode = `st${Date.now().toString().slice(-6)}`;

  await loginAsAdmin(page);
  await page.getByRole('link', { name: /Form Studio/i }).click();
  await expect(page).toHaveURL(/\/studio/);
  await assertAccessible(page);

  // Set unique form code, add a Number field, and move it up
  await page.getByLabel(/Form code/i).fill(formCode);
  await page.getByRole('button', { name: 'Number', exact: true }).click();
  await page.getByRole('button', { name: /Move up: number_2/i }).click();

  // Live Preview tab + language toggle
  await page.getByRole('tab', { name: /Live Preview/i }).click();
  await expect(page.getByText(/Interactive preview only/i)).toBeVisible();
  const previewPanel = page.getByLabel('Live Preview');
  await previewPanel.getByRole('button', { name: 'தமிழ்', exact: true }).click();
  await previewPanel.getByRole('button', { name: 'EN', exact: true }).click();

  // Translations tab coverage
  await page.getByRole('tab', { name: /Translations/i }).click();
  await expect(page.getByText(/EN: 3\/3/)).toBeVisible();

  // Workflow tab active-officer badge (bind Level 1 -> L1_OFFICER, Level 2 -> L2_OFFICER)
  await page.getByRole('tab', { name: /Workflow/i }).click();
  const desigSelects = page.getByLabel(/Designation/i);
  await desigSelects.nth(0).selectOption('L1_OFFICER');
  await desigSelects.nth(1).selectOption('L2_OFFICER');
  await expect(page.getByText(/1 active officer\(s\)/i).first()).toBeVisible();

  // Dry-run preview -> Data Model & Changes tabs
  await page.getByRole('button', { name: /Dry-run preview/i }).click();
  await page.getByRole('tab', { name: /Data Model/i }).click();
  await expect(page.getByLabel('Data Model').getByText(/Target table:/i)).toBeVisible();
  await expect(page.getByLabel('Data Model').getByText(/CREATE TABLE/i)).toBeVisible();

  await page.getByRole('tab', { name: /Changes/i }).click();
  await expect(page.getByLabel('Changes').getByText('Initial release', { exact: true })).toBeVisible();

  await assertAccessible(page);

  // Publish
  await page.getByRole('button', { name: /Publish version/i }).click();
  await page.getByRole('button', { name: /Confirm and publish/i }).click();
  await expect(page.getByText(/Form published successfully/i)).toBeVisible();
});
