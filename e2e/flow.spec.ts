import { expect, test, type Page } from '@playwright/test';

async function open(page: Page) {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.goto('/');
  await expect(page.getByRole('button', { name: /^Ask Agent/ })).toBeVisible();
}

test('a test run takes the urgent path and lands in History', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.getByRole('button', { name: 'Run test' }).click();
  const panel = page.getByRole('complementary', { name: 'Test' });
  await expect(panel.getByText('Took path "Urgent".')).toBeVisible();
  await expect(panel.getByText(/Posted to #critical: "Urgent from Brightline/)).toBeVisible();

  await panel.getByRole('button', { name: 'Open in History' }).click();
  await expect(page.getByRole('tab', { name: 'History' })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByRole('heading', { name: 'Brightline' })).toBeVisible();
});

test('after a test run, Back to editing clears the run and opens the editor again', async ({
  page,
}, testInfo) => {
  await open(page);
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.getByRole('button', { name: 'Run test' }).click();
  const panel = page.getByRole('complementary', { name: 'Test' });
  await expect(panel.getByText('Took path "Urgent".')).toBeVisible();
  await expect(page.getByText('Test run shown on the canvas')).toBeVisible();

  await panel.getByRole('button', { name: 'Back to editing' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page.getByText('Test run shown on the canvas')).toHaveCount(0);

  // On a phone the Test sheet covers the canvas, so this part is for wider screens.
  if (testInfo.project.name === 'mobile') return;

  // Clicking a step during a shown run also returns to editing.
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.getByRole('button', { name: 'Run test' }).click();
  await expect(page.getByText('Test run shown on the canvas')).toBeVisible();
  await page.getByRole('button', { name: /^Send email/ }).click();
  await expect(page.getByText('Test run shown on the canvas')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Send email' })).toBeVisible();
});

test('each sample request goes down its own path', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  const panel = page.getByRole('complementary', { name: 'Test' });
  await panel.getByText('Invoice question').click();
  await panel.getByRole('button', { name: 'Run test' }).click();
  await expect(panel.getByText('Took path "Billing".')).toBeVisible();
  await panel.getByText('General question').click();
  await panel.getByRole('button', { name: 'Run test' }).click();
  await expect(panel.getByText(/took the Fallback path "Everything else"/)).toBeVisible();
});

test('moving a step above the data it needs is flagged, and undo fixes it', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: /^Move Branch/ }).focus();
  await page.keyboard.press('ArrowUp');
  await expect(page.getByText('Branch moved to position 1 of 3.')).toBeVisible();
  await expect(page.getByText(/^\d+ errors? to fix$/)).toBeVisible();

  await page.getByRole('button', { name: 'Show' }).click();
  await expect(
    page.getByText(/Uses @Ask Agent · Priority, which is not available here/),
  ).toBeVisible();

  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.getByText(/^\d+ errors? to fix$/)).toHaveCount(0);
});

test('dragging the tall Branch card above the agent reorders it', async ({ page }) => {
  await open(page);
  const handle = page.getByRole('button', { name: /^Move Branch/ });
  const target = page.getByRole('button', { name: /^Move Ask Agent/ });
  const from = (await handle.boundingBox())!;
  const to = (await target.boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  await page.mouse.move(from.x + from.width / 2, from.y - 20, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, to.y + 2, { steps: 12 });
  await page.mouse.up();
  // Handles in page order; the steps inside Branch's paths sit between Branch and Ask Agent.
  const order = await page
    .locator('[aria-roledescription="draggable step"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')?.split('.')[0]));
  expect(order[0]).toBe('Move Branch');
  expect(order.indexOf('Move Ask Agent')).toBeGreaterThan(order.indexOf('Move Add task 2'));
});

test('add a step, fill it with @ data, save, and it is still there after a reload', async ({
  page,
}) => {
  await open(page);
  await page.getByRole('button', { name: 'Add Step here' }).last().click();
  await page.getByRole('menuitem', { name: /Send Slack message/ }).click();
  await expect(page.getByRole('heading', { name: 'Send Slack message 2' })).toBeVisible();
  await expect(page.getByText('1 error to fix')).toBeVisible();

  const message = page.getByRole('combobox', { name: 'Message' });
  await message.click();
  await page.keyboard.type('New request from @comp');
  await expect(page.getByRole('option', { name: 'Company' })).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(message).toContainText('@Form submitted · Company');
  await expect(page.getByText('1 error to fix')).toHaveCount(0);

  await page.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByText('Unsaved')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('button', { name: /^Send Slack message 2/ })).toBeVisible();
});

test('the loop nudges each owner and Filter Data skips the unassigned task', async ({ page }) => {
  await open(page);
  const picker = page.locator('#flow-picker');
  if (await picker.isVisible()) await picker.selectOption({ label: 'Overdue task nudges' });
  else await page.getByRole('button', { name: /Overdue task nudges/ }).click();
  await page.getByRole('button', { name: 'Test', exact: true }).click();
  await page.getByRole('button', { name: 'Run test' }).click();
  const panel = page.getByRole('complementary', { name: 'Test' });
  await expect(panel.getByText('Ran for 3 items, 1 skipped.')).toBeVisible();
  await expect(panel.getByText(/to luis@northwind.studio/)).toBeVisible();
});

test('a flow with errors cannot be switched on', async ({ page }) => {
  await open(page);
  const toggle = page.getByRole('switch');
  await toggle.uncheck({ force: true });
  await expect(toggle).not.toBeChecked();

  // Deleting the agent leaves the Branch checking data that no longer exists.
  await page.getByRole('button', { name: /^Ask Agent/ }).click();
  await page.getByRole('button', { name: 'Delete' }).click();
  await expect(page.getByText(/^\d+ errors? to fix$/)).toBeVisible();

  await toggle.click({ force: true });
  await expect(toggle).not.toBeChecked();
  await expect(
    page.getByRole('status').getByText(/before turning this automation on/),
  ).toBeVisible();
});

test('no sideways scroll on a 360px phone', async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 760 });
  await open(page);
  const overflow = () =>
    page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: /^Send email/ }).click();
  expect(await overflow()).toBeLessThanOrEqual(0);
  await page.getByRole('button', { name: 'Close settings' }).click();
  await page.getByRole('tab', { name: 'History' }).click();
  expect(await overflow()).toBeLessThanOrEqual(0);
});
