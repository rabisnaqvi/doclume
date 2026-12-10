import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

const source = readFileSync('tests/fixtures/template.md.njk', 'utf8');
const themes = ['manual', 'console'] as const;

async function open(page: Page, markdown: string, name: string, theme = 'manual'): Promise<void> {
  await page.addInitScript(
    ([md, n, t]) => {
      localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: t }));
      localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown: md, name: n }));
    },
    [markdown, name, theme],
  );
  await page.goto('/');
  await page.addStyleTag({ content: ':root { --reader-width: 560px !important; }' });
  await page.evaluate(() => document.fonts.ready);
}

for (const theme of themes) {
  test(`template tags render as tokens (${theme})`, async ({ page }) => {
    await open(page, source, 'template.md.njk', theme);

    const reader = page.locator('article.markdown');
    await expect(reader.locator('.tpl-tag').first()).toBeVisible();

    const box = await reader.boundingBox();
    expect(box).not.toBeNull();
    await expect(page).toHaveScreenshot(`template-${theme}.png`, {
      clip: { x: box!.x, y: box!.y, width: 560, height: 700 },
      maxDiffPixelRatio: 0.05,
    });
  });
}

test('plain markdown files keep template-looking text as is', async ({ page }) => {
  await open(page, '# Vue\n\nBind with {{ msg }}.', 'vue.md');

  const reader = page.locator('article.markdown');
  await expect(reader).toContainText('Bind with {{ msg }}.');
  await expect(reader.locator('.tpl-tag, .tpl-block')).toHaveCount(0);
});
