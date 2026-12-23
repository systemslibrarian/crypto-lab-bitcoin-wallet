import { expect, test } from '@playwright/test';

const DOIS = [
  '10.1145/3319535.3354236',
  '10.1145/3460120.3484807',
  '10.1007/978-3-662-47854-7_31',
  '10.1007/978-3-319-39555-5_9',
  '10.1515/tmmp-2016-0030',
  '10.1145/3830454.3832700',
  '10.14722/ndss.2026.242854',
];

test('Further reading is visible outside main with pinned matching links', async ({ page }) => {
  await page.goto('.');
  const section = page.locator('#further-reading');
  await expect(section.getByRole('heading', { name: 'Further reading' })).toBeVisible();
  expect(await section.evaluate((node) => node.closest('main') === null)).toBe(true);
  const links = section.locator('a');
  await expect(links).toHaveCount(8);
  for (let index = 0; index < DOIS.length; index += 1) {
    const link = links.nth(index < 3 ? index : index + 1);
    await expect(link).toHaveText(`doi:${DOIS[index]}`);
    await expect(link).toHaveAttribute('href', `https://doi.org/${DOIS[index]}`);
  }
  await expect(links.nth(3)).toHaveText('Official source (no DOI)');
  await expect(links.nth(3)).toHaveAttribute('href', 'https://eprint.iacr.org/2026/2300');
  await expect(section.locator('ul > li')).toHaveCount(8);
});

test('Further reading remains visible when a Challenge deep link is active', async ({ page }) => {
  await page.goto('./#challenge');
  await expect(page.locator('#student-code')).toBeVisible({ timeout: 180_000 });
  await expect(page.locator('#further-reading')).toBeVisible();
  await expect(page.locator('#further-reading ul > li')).toHaveCount(8);
  await expect(page.locator('#challenge')).toHaveAttribute('data-runner-release', '2026.12.10.1');
});
