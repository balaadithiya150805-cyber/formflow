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

async function login(
  page: import('@playwright/test').Page,
  email: string,
  password = 'DemoUser!2026',
) {
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('alpha');
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('Admin Build a form -> ZIP download -> Upload package -> Publish -> Applicant access control + axe a11y', async ({
  page,
}, testInfo) => {
  const suffix = Date.now().toString().slice(-6);
  const formName = `Hall Pass ${suffix}`;
  const formCode = `hp${suffix}`;

  // 1. Admin logs in and opens Build a form
  await login(page, 'admin@alpha.gov.example');
  await page.getByRole('link', { name: /Build a form/i }).click();
  await expect(page).toHaveURL(/\/admin\/build-json/);
  await assertAccessible(page);

  await page.getByLabel(/Form name/i).fill(formName);
  await page.getByLabel(/Short code/i).fill(formCode);

  // Field 1: Text
  await page.getByLabel('Field name').first().fill('Visitor Name');
  await page.locator('#jb-form-name').scrollIntoViewIfNeeded();
  await page.getByLabel('Must be answered').first().check();

  // Field 2: Dropdown
  await page.getByRole('button', { name: /Add a field/i }).click();
  await page.getByLabel('Field name').nth(1).fill('Pass Type');
  await page.getByLabel('Type').nth(1).selectOption('dropdown');
  await page.getByLabel('Choice 1').fill('Daily');
  await page.getByLabel('Choice 2').fill('Monthly');

  // Approval level: verify Who approves dropdown adds removable chip (L1–L5 Officer)
  await page.getByLabel('Who approves').first().selectOption('L2_OFFICER');
  await expect(page.getByRole('button', { name: /Remove .*L2_OFFICER/i })).toBeVisible();

  // Make the JSON & verify 4 files render
  await page.getByRole('button', { name: /Make the JSON/i }).click();
  await expect(page.getByText('manifest.json', { exact: true })).toBeVisible();
  await expect(page.getByText('form.schema.json', { exact: true })).toBeVisible();
  await expect(page.getByText('workflow.json', { exact: true })).toBeVisible();
  await expect(page.getByText('labels/en.json', { exact: true })).toBeVisible();
  await assertAccessible(page);

  // Check and preview modal
  await page.getByRole('button', { name: /Check and preview/i }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog').getByText(/Interactive form preview/i)).toBeVisible();
  await page.getByRole('button', { name: /Close/i }).click();

  // Download ZIP package
  const downloadPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: /Download package \(zip\)/i }).click();
  const download = await downloadPromise;
  const zipPath = testInfo.outputPath(download.suggestedFilename());
  await download.saveAs(zipPath);

  // 2. Navigate to Upload package, verify drag-and-drop dropzone, upload ZIP, preview & publish
  await page.getByRole('link', { name: /Upload package/i }).click();
  await expect(page).toHaveURL(/\/admin\/upload-package/);
  await expect(page.getByTestId('package-dropzone')).toBeVisible();
  await expect(page.getByText(/Drag and drop your \.zip package/i)).toBeVisible();
  await assertAccessible(page);

  await page.locator('#package-file-input').setInputFiles(zipPath);
  await expect(page.getByText(formName)).toBeVisible();
  await expect(page.getByText(formCode, { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: /Remove \/ Upload another file/i })).toBeVisible();
  await assertAccessible(page);

  await page.getByRole('button', { name: /Create & Publish Form/i }).click();
  await expect(page.getByText(/was created and published/i)).toBeVisible();

  // 3. Sign out, log in as Applicant, verify access control + form visibility
  await page.getByRole('button', { name: /Sign out/i }).first().click();
  await expect(page).toHaveURL(/\/login/);

  await login(page, 'applicant@alpha.gov.example');
  await expect(page.getByRole('link', { name: /Build a form/i })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /Upload package/i })).toHaveCount(0);

  await page.goto('/admin/build-json');
  await expect(page).toHaveURL(/\/forms/);

  await page.goto('/admin/upload-package');
  await expect(page).toHaveURL(/\/forms/);

  await expect(page.getByText(formName)).toBeVisible();
  await assertAccessible(page);
});
