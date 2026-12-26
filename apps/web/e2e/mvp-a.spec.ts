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

async function loginAs(
  page: import('@playwright/test').Page,
  email: string,
  password = 'DemoUser!2026',
  tenantCode = 'alpha',
) {
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill(tenantCode);
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('MVP-A E2E: Schema Hub publish -> Submit -> L1 Approve -> L2 Return -> Resubmit -> L2 Approve + axe a11y', async ({
  page,
}) => {
  // 1. Admin logs in, previews & publishes sample package
  await loginAs(page, 'admin@alpha.gov.example');
  await expect(page).toHaveURL(/\/hub/);
  await assertAccessible(page);

  await page.getByRole('button', { name: /Load sample package/i }).click();
  await page.getByRole('button', { name: /Dry-run preview/i }).click();
  await expect(page.getByText(/Initial release|Safe \/ additive/i)).toBeVisible();

  await page.getByRole('button', { name: /Publish version/i }).click();
  await page.getByRole('button', { name: /Confirm and publish/i }).click();
  await expect(page.getByText(/Form published successfully/i)).toBeVisible();

  // 2. Applicant logs in, submits permit01
  await page.getByRole('button', { name: /Sign out/i }).click();
  await loginAs(page, 'applicant@alpha.gov.example');
  await expect(page).toHaveURL(/\/forms/);
  await assertAccessible(page);

  await page.goto('/forms/permit01');
  await page.getByLabel(/Applicant Name/i).fill('Meera Nair');
  await page.getByLabel(/Pan Number/i).fill('ABCDE1234F');
  await page.getByLabel(/Requested Amount/i).fill('5000');
  await page.getByRole('button', { name: /Submit application/i }).click();

  await expect(page.getByText(/Application submitted/i)).toBeVisible();
  const refText = await page.locator('span.font-mono').first().innerText();

  // 3. Level 1 Officer (CLERK) approves
  await page.getByRole('button', { name: /Sign out/i }).click();
  await loginAs(page, 'clerk@alpha.gov.example');
  await page.goto('/inbox');
  await assertAccessible(page);

  await page.getByRole('row', { name: new RegExp(refText) }).getByRole('button', { name: /Review/i }).click();
  await page.getByLabel(/Remarks/i).fill('Clerk verified');
  await page.getByRole('button', { name: /^Approve$/i }).click();

  // 4. Level 2 Officer (TAHSILDAR) returns for correction
  await page.getByRole('button', { name: /Sign out/i }).click();
  await loginAs(page, 'tahsildar@alpha.gov.example');
  await page.goto('/inbox');

  await page.getByRole('row', { name: new RegExp(refText) }).getByRole('button', { name: /Review/i }).click();
  await page.getByLabel(/Remarks/i).fill('Update requested amount');
  await page.getByRole('button', { name: /Return for correction/i }).click();

  // 5. Applicant resubmits (re-enters masked PAN field)
  await page.getByRole('button', { name: /Sign out/i }).click();
  await loginAs(page, 'applicant@alpha.gov.example');
  await page.goto('/submissions');
  await assertAccessible(page);

  await page.getByRole('button', { name: refText }).click();
  await expect(page.getByText(/Sensitive masked fields were cleared/i)).toBeVisible();
  await page.getByLabel(/pan_number|Pan Number/i).fill('ABCDE1234F');
  await page.getByLabel(/requested_amount|Requested Amount/i).fill('4500');
  await page.getByRole('button', { name: /Resubmit application/i }).click();

  // 6. Level 2 Officer (TAHSILDAR) gives final approval (lands directly at L2!)
  await page.getByRole('button', { name: /Sign out/i }).click();
  await loginAs(page, 'tahsildar@alpha.gov.example');
  await page.goto('/inbox');

  await page.getByRole('row', { name: new RegExp(refText) }).getByRole('button', { name: /Review/i }).click();
  await page.getByLabel(/Remarks/i).fill('Final approval');
  await page.getByRole('button', { name: /^Approve$/i }).click();
  await expect(page.getByRole('row', { name: new RegExp(refText) })).toHaveCount(0);
});
