import { type Page, expect, test } from '@playwright/test';

async function waitForTx(page: Page) {
  const latest = page.getByTestId('tx').first();
  await expect(latest).toHaveAttribute('data-status', /success|error/, { timeout: 90_000 });
  const status = await latest.getAttribute('data-status');
  if (status !== 'success') throw new Error(`Transaction failed: ${await latest.innerText()}`);
}

async function reveal(page: Page, testId: string) {
  await page.getByTestId(`${testId}-reveal`).click();
  const el = page.getByTestId(testId);
  await expect(el).toHaveAttribute('data-value', /.+/);
  return el;
}

test('employer pays an encrypted salary; employee, verifier and auditor see only what they are allowed to', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(e.message));

  await page.goto('/');
  await expect(page.getByTestId('network')).toContainText('Local Hardhat');
  await expect(page.getByTestId('gas-balance')).toContainText('100.0000');

  // Employer: create org, fund the confidential treasury, authorize payroll.
  await page.getByTestId('org-name').fill('Acme Labs');
  await page.getByTestId('create-org').click();
  await waitForTx(page);
  await expect(page.getByRole('heading', { name: 'Acme Labs' })).toBeVisible();

  await page.getByTestId('faucet').click();
  await waitForTx(page);
  await expect(page.getByTestId('usdt-balance')).toHaveText('10,000.00');

  await page.getByTestId('shield-amount').fill('10000');
  await page.getByTestId('shield').click();
  await waitForTx(page);
  await expect(page.getByTestId('usdt-balance')).toHaveText('0.00');
  await expect(await reveal(page, 'cusdt-balance')).toHaveText('10,000.00 cUSDT');

  await page.getByTestId('authorize').click();
  await waitForTx(page);
  await expect(page.getByTestId('operator-status')).toHaveText('Authorized');

  // Add the demo employee with a browser-encrypted salary.
  await page.getByTestId('use-demo-employee').click();
  const employee = (await page.getByTestId('employee-address').inputValue()).toLowerCase();
  await page.getByTestId('employee-salary').fill('4200');
  await page.getByTestId('add-employee').click();
  await waitForTx(page);
  await expect(page.getByTestId('staff-table')).toBeVisible();
  await expect(await reveal(page, `salary-${employee}`)).toHaveText('4,200.00 cUSDT');
  await expect(await reveal(page, 'monthly-total')).toHaveText('4,200.00 cUSDT');

  await page.getByTestId('run-payroll').click();
  await waitForTx(page);
  await expect(page.getByTestId('runs')).toHaveText('1');
  await expect(await reveal(page, `payment-${employee}`)).toHaveText('4,200.00 cUSDT');
  await expect(await reveal(page, 'total-paid')).toHaveText('4,200.00 cUSDT');
  await expect(await reveal(page, 'cusdt-balance')).toHaveText('5,800.00 cUSDT');

  await page.getByTestId('use-demo-auditor').click();
  await page.getByTestId('grant-auditor').click();
  await waitForTx(page);
  await expect(page.getByTestId('auditor-list')).toBeVisible();

  // Employee: decrypts own pay, creates an income proof for the verifier.
  await page.getByTestId('wallet-Employee').click();
  await expect(page.getByRole('heading', { name: 'Employed at Acme Labs' })).toBeVisible();
  await expect(await reveal(page, 'my-salary')).toHaveText('4,200.00 cUSDT');
  await expect(await reveal(page, 'employee-balance')).toHaveText('4,200.00 cUSDT');
  await page.getByTestId('use-demo-verifier').click();
  await page.getByTestId('threshold').fill('3000');
  await page.getByTestId('attest').click();
  await waitForTx(page);

  // Verifier: learns only yes/no; as auditor decrypts totals but not the salary.
  await page.getByTestId('wallet-Verifier').click();
  await expect(page.getByTestId('attestation-table')).toBeVisible();
  const proof = page.locator('[data-testid^="attestation-"][data-testid$="-reveal"]').first();
  const proofId = (await proof.getAttribute('data-testid'))!.replace('-reveal', '');
  await expect(await reveal(page, proofId)).toHaveText('✓ Meets threshold');

  await page.getByTestId('use-demo-employer').click();
  await expect(page.getByTestId('auditor-status')).toHaveText('You are an auditor');
  await expect(await reveal(page, 'audit-monthly')).toHaveText('4,200.00 cUSDT');
  await expect(await reveal(page, 'audit-paid')).toHaveText('4,200.00 cUSDT');

  // The verifier was never granted the employee's cUSDT balance or salary.
  await page.getByTestId('tab-Employee').click();
  await expect(page.getByText("You're not on a payroll yet")).toBeVisible();

  expect(consoleErrors).toEqual([]);
});

test('ACL blocks decrypting a salary you were not granted', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(e.message));

  await page.goto('/');
  await page.getByTestId('org-name').fill('Globex');
  await page.getByTestId('create-org').click();
  await waitForTx(page);
  await page.getByTestId('use-demo-employee').click();
  await page.getByTestId('employee-salary').fill('9000');
  await page.getByTestId('add-employee').click();
  await waitForTx(page);

  // The verifier audits Globex without auditor rights: decrypt must be refused.
  await page.getByTestId('wallet-Verifier').click();
  await page.getByTestId('use-demo-employer').click();
  await expect(page.getByTestId('auditor-status')).toHaveText('Not an auditor');
  await page.getByTestId('audit-monthly-reveal').click();
  await expect(page.getByTestId('audit-monthly-error')).toBeVisible();
  await expect(page.getByTestId('audit-monthly')).not.toHaveAttribute('data-value', /.+/);

  expect(consoleErrors).toEqual([]);
});

test('form validation rejects bad input without sending a transaction', async ({ page }) => {
  const consoleErrors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
  page.on('pageerror', (e) => consoleErrors.push(e.message));
  await page.goto('/');
  await page.getByTestId('org-name').fill('Initech');
  await page.getByTestId('create-org').click();
  await waitForTx(page);
  await page.getByTestId('employee-address').fill('not-an-address');
  await page.getByTestId('add-employee').click();
  await expect(page.getByText('Enter a valid employee address')).toBeVisible();
  await page.getByTestId('use-demo-employee').click();
  await page.getByTestId('employee-salary').fill('-5');
  await page.getByTestId('add-employee').click();
  await expect(page.getByText('Enter a positive amount')).toBeVisible();
  await expect(page.getByTestId('tx')).toHaveCount(1);
  expect(consoleErrors).toEqual([]);
});
