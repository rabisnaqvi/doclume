import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

const markdown = readFileSync('tests/fixtures/scroll-affordance.md', 'utf8');
const themes = ['library', 'lamplight', 'manual', 'console', 'contrast'] as const;

for (const theme of themes) {
  test(`scroll fade shows only on overflowing blocks (${theme})`, async ({ page }) => {
    await page.addInitScript(
      ([md, t]) => {
        localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: t }));
        localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown: md, name: 'scroll-affordance.md' }));
      },
      [markdown, theme],
    );
    await page.goto('/');
    await page.addStyleTag({ content: ':root { --reader-width: 560px !important; }' });
    await page.evaluate(() => document.fonts.ready);
    await expect(page.locator('article.markdown .mermaid svg')).toBeVisible();

    const reader = page.locator('article.markdown');
    // Fixed-size clip: element height differs by ~1px between macOS and Linux font metrics,
    // and Playwright cannot compare images of different sizes.
    const box = await reader.boundingBox();
    expect(box).not.toBeNull();
    await expect(page).toHaveScreenshot(`scroll-affordance-${theme}.png`, {
      clip: { x: box!.x, y: box!.y, width: 560, height: 900 },
      maxDiffPixelRatio: 0.05,
    });

    // Table, code and math overflow; mermaid scales to fit; the "Fits" blocks fit.
    const scrollers = reader.locator('.markdown-table-wrap, .code-block__scroll, .math-block, .mermaid');
    const flags = await scrollers.evaluateAll((els) =>
      els.map((el) => ({
        left: el.hasAttribute('data-scroll-left'),
        right: el.hasAttribute('data-scroll-right'),
      })),
    );
    expect(flags.filter((f) => f.right)).toHaveLength(3);
    expect(flags.filter((f) => f.left)).toHaveLength(0);

    // Scrolling to the end swaps the flags on the first table.
    const table = reader.locator('.markdown-table-wrap').first();
    await table.evaluate((el) => { el.scrollLeft = el.scrollWidth; });
    await expect(table).toHaveAttribute('data-scroll-left', '');
    await expect(table).not.toHaveAttribute('data-scroll-right', '');
  });
}
