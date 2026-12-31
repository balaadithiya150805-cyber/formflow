import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

interface RuntimeIssues {
  consoleErrors: string[];
  pageErrors: string[];
  networkErrors: string[];
}

function attachIssueListeners(page: Page): RuntimeIssues {
  const issues: RuntimeIssues = {
    consoleErrors: [],
    pageErrors: [],
    networkErrors: [],
  };

  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      const locUrl = msg.location().url ?? '';
      // Ignore expected browser log for unauthenticated initial refresh check
      if (
        text.includes('401') &&
        (text.includes('/api/v1/auth/refresh') || locUrl.includes('/api/v1/auth/refresh'))
      ) {
        return;
      }
      issues.consoleErrors.push(locUrl ? `${text} (${locUrl})` : text);
    }
  });

  page.on('pageerror', (err) => {
    issues.pageErrors.push(err.message);
  });

  page.on('response', (res) => {
    const status = res.status();
    if (status >= 400) {
      const url = res.url();
      // Expected unauthenticated session check on first load
      if (status === 401 && url.includes('/api/v1/auth/refresh')) return;
      issues.networkErrors.push(`${status} ${res.request().method()} ${url}`);
    }
  });

  return issues;
}

async function assertAccessible(page: Page, contextLabel: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa'])
    .analyze();
  const severe = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious',
  );
  expect(severe, `axe violations on ${contextLabel}`).toEqual([]);
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  expect(
    overflow.scrollWidth,
    `Horizontal overflow on ${label} (${overflow.scrollWidth}px > ${overflow.clientWidth}px)`,
  ).toBeLessThanOrEqual(overflow.clientWidth + 1);
}

async function login(page: Page, email: string, password = 'DemoUser!2026') {
  await page.goto('/login');
  await page.getByLabel(/Department code/i).fill('alpha');
  await page.getByLabel(/Email address/i).fill(email);
  await page.getByLabel(/Password/i).fill(password);
  await page.getByRole('button', { name: /Sign in/i }).click();
  await expect(page).not.toHaveURL(/\/login/);
}

test('Full-site QA audit: Admin routes, desktop/mobile overflow, console/network errors & axe a11y', async ({
  page,
}) => {
  const issues = attachIssueListeners(page);
  await page.setViewportSize({ width: 1440, height: 900 });

  await page.goto('/login');
  await assertNoHorizontalOverflow(page, '/login desktop');
  await assertAccessible(page, '/login');

  await login(page, 'admin@alpha.gov.example');

  const adminRoutes = [
    '/hub',
    '/studio',
    '/admin/build-json',
    '/admin/upload-package',
    '/inbox',
    '/forms',
    '/submissions',
  ];

  for (const route of adminRoutes) {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(route);
    await page.waitForLoadState('networkidle');
    await assertNoHorizontalOverflow(page, `${route} desktop`);
    await assertAccessible(page, `${route} desktop`);

    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(100);
    await assertNoHorizontalOverflow(page, `${route} mobile`);
  }

  expect(issues.pageErrors, 'Uncaught page errors (Admin)').toEqual([]);
  expect(issues.consoleErrors, 'Console errors (Admin)').toEqual([]);
  expect(issues.networkErrors, 'Unexpected >=400 responses (Admin)').toEqual([]);
});

test('Full-site QA audit: Role isolation & non-admin crawl (Applicant, L1 Officer, L2 Officer)', async ({
  page,
}) => {
  const roles = [
    {
      name: 'Applicant',
      email: 'applicant@alpha.gov.example',
      home: /\/forms/,
      allowed: ['/forms', '/submissions'],
    },
    {
      name: 'L1 Officer',
      email: 'clerk@alpha.gov.example',
      home: /\/inbox/,
      allowed: ['/inbox', '/forms', '/submissions'],
    },
    {
      name: 'L2 Officer',
      email: 'tahsildar@alpha.gov.example',
      home: /\/inbox/,
      allowed: ['/inbox', '/forms', '/submissions'],
    },
  ];

  const adminOnlyRoutes = ['/hub', '/studio', '/admin/build-json', '/admin/upload-package'];

  for (const role of roles) {
    const issues = attachIssueListeners(page);
    await page.setViewportSize({ width: 1440, height: 900 });
    await login(page, role.email);

    // Admin links must never be visible
    await expect(page.getByRole('link', { name: /Schema Hub/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Form Studio/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Build a form/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Upload package/i })).toHaveCount(0);

    // Admin routes must redirect away
    for (const adminRoute of adminOnlyRoutes) {
      await page.goto(adminRoute);
      await expect(page, `${role.name} accessing ${adminRoute}`).toHaveURL(role.home);
    }

    // Crawl allowed routes: no raw JSON schema leaks, no overflow, no axe severe issues
    for (const route of role.allowed) {
      await page.goto(route);
      await page.waitForLoadState('networkidle');
      const bodyText = await page.locator('body').innerText();
      expect(bodyText, `Raw "$schema" leak on ${route} for ${role.name}`).not.toContain('"$schema"');
      expect(
        bodyText,
        `Raw "additionalProperties" leak on ${route} for ${role.name}`,
      ).not.toContain('"additionalProperties"');
      await assertNoHorizontalOverflow(page, `${role.name} ${route} desktop`);
      await assertAccessible(page, `${role.name} ${route}`);
    }

    expect(issues.pageErrors, `Uncaught page errors (${role.name})`).toEqual([]);
    expect(issues.consoleErrors, `Console errors (${role.name})`).toEqual([]);
    expect(issues.networkErrors, `Unexpected >=400 responses (${role.name})`).toEqual([]);

    // Sign out for next role
    await page.getByRole('button', { name: /Sign out/i }).first().click();
    await expect(page).toHaveURL(/\/login/);
    page.removeAllListeners('console');
    page.removeAllListeners('pageerror');
    page.removeAllListeners('response');
  }
});
