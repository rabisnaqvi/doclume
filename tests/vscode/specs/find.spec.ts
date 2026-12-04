import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

const markdown = readFileSync('tests/fixtures/search.md', 'utf8');

// "lantern" appears 7 times (case-insensitive) in the fixture.
const LANTERN_HITS = 7;

test.beforeEach(async ({ page }) => {
  await page.addInitScript((md) => {
    (globalThis as any).__DOCLUME_INIT__ = { markdown: md, theme: 'manual' };
    (globalThis as any).acquireVsCodeApi = () => ({ postMessage() {} });
  }, markdown);
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('article.markdown h1')).toBeVisible();
});

const bar = (page: Page) => page.locator('.vsc-find');
const input = (page: Page) => page.getByRole('textbox', { name: 'Find in preview' });
const status = (page: Page) => page.locator('.vsc-find__status');
const highlightCount = (page: Page) =>
  page.evaluate(() => {
    const css = CSS as unknown as { highlights: Map<string, { size: number }> };
    return css.highlights.get('doclume-search')?.size ?? 0;
  });
const post = (page: Page, data: unknown) =>
  page.evaluate((d) => window.dispatchEvent(new MessageEvent('message', { data: d })), data);

test('Cmd/Ctrl+F opens the find bar with the input focused', async ({ page }) => {
  await expect(bar(page)).toHaveCount(0);
  await page.keyboard.press('ControlOrMeta+f');
  await expect(bar(page)).toBeVisible();
  await expect(input(page)).toBeFocused();
});

test('no native focus ring on the input, even with VS Code\'s default webview styles', async ({ page }) => {
  // Same rule VS Code injects into every webview (workbench `_defaultStyles`).
  await page.addStyleTag({
    content: 'a:focus, input:focus, select:focus, textarea:focus { outline: 1px solid -webkit-focus-ring-color; outline-offset: -1px; }',
  });
  await page.keyboard.press('ControlOrMeta+f');
  await expect(input(page)).toBeFocused();
  await expect(input(page)).toHaveCSS('outline-style', 'none');
  // The container border still shows focus.
  await expect(bar(page)).toHaveCSS('border-top-color', await page.evaluate(() => {
    const probe = document.createElement('i');
    probe.style.color = getComputedStyle(document.documentElement).getPropertyValue('--accent');
    document.body.appendChild(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  }));
});

test('the host "find" message opens the bar', async ({ page }) => {
  await post(page, { type: 'find' });
  await expect(input(page)).toBeFocused();
});

test('counts and highlights hits, Enter / Shift+Enter navigate', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+f');
  await input(page).fill('lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  expect(await highlightCount(page)).toBe(LANTERN_HITS);

  await input(page).press('Enter');
  await expect(status(page)).toHaveText(`2 of ${LANTERN_HITS}`);
  await input(page).press('Shift+Enter');
  await input(page).press('Shift+Enter');
  await expect(status(page)).toHaveText(`${LANTERN_HITS} of ${LANTERN_HITS}`);
});

test('Escape closes the bar and clears highlights; reopening restores the query', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+f');
  await input(page).fill('lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);

  await input(page).press('Escape');
  await expect(bar(page)).toHaveCount(0);
  await expect.poll(() => highlightCount(page)).toBe(0);

  await page.keyboard.press('ControlOrMeta+f');
  await expect(input(page)).toHaveValue('lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
});

test('F3 / Shift+F3 reopen the bar with the last query and step through hits', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+f');
  await input(page).fill('lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  await input(page).press('Escape');
  await expect(bar(page)).toHaveCount(0);

  await page.keyboard.press('F3');
  await expect(bar(page)).toBeVisible();
  await expect(status(page)).toHaveText(`2 of ${LANTERN_HITS}`);
  await page.keyboard.press('Shift+F3');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
});

test('seeds the query from a single-line selection', async ({ page }) => {
  await page.evaluate(() => {
    const h = document.querySelector('article.markdown h1')!;
    const range = document.createRange();
    range.selectNodeContents(h);
    const sel = window.getSelection()!;
    sel.removeAllRanges();
    sel.addRange(range);
  });
  await page.keyboard.press('ControlOrMeta+f');
  await expect(input(page)).toHaveValue('Search fixture');
  await expect(status(page)).toHaveText('1 of 1');
});

test('case / whole-word / regex toggles and Alt shortcuts', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+f');
  await input(page).fill('Lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  await page.getByRole('button', { name: /Match case/ }).click();
  await expect(status(page)).toHaveText('1 of 1');

  await page.getByRole('button', { name: /Match case/ }).click();
  await input(page).fill('lamp');
  await expect(status(page)).toHaveText('1 of 4');
  await input(page).press('Alt+KeyW');
  await expect(status(page)).toHaveText('1 of 2');

  await input(page).press('Alt+KeyW');
  await input(page).press('Alt+KeyR');
  await input(page).fill('(');
  await expect(status(page)).toHaveText('Invalid pattern');
  await expect(bar(page)).toHaveClass(/vsc-find--error/);
});

test('keeps the query and re-runs the search when the source is edited', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+f');
  await input(page).fill('lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);

  await post(page, { type: 'update', markdown: '# Edited\n\nlantern one. lantern two.\n' });
  await expect(page.locator('article.markdown h1')).toHaveText('Edited');
  await expect(status(page)).toHaveText('1 of 2');
  await expect(input(page)).toHaveValue('lantern');
});

test('a catastrophic regex reports "Pattern too slow" instead of freezing the preview', async ({ page }) => {
  await post(page, { type: 'update', markdown: `# Slow\n\n${'a'.repeat(40)}!\n` });
  await expect(page.locator('article.markdown h1')).toHaveText('Slow');
  await page.keyboard.press('ControlOrMeta+f');
  await page.getByRole('button', { name: /regular expression/ }).click();
  await input(page).fill('(a+)+$');
  await expect(status(page)).toHaveText('Pattern too slow', { timeout: 5000 });

  // The page is still responsive and a sane pattern works again.
  await input(page).fill('a+');
  await expect(status(page)).toHaveText('1 of 1');
});

test('searches mermaid text once the diagram has rendered', async ({ page }) => {
  await expect(page.locator('article.markdown .mermaid svg')).toBeVisible();
  await page.keyboard.press('ControlOrMeta+f');
  await input(page).fill('Beacon');
  await expect(status(page)).toHaveText('1 of 1');
});

test('find-bar visual', async ({ page }) => {
  await page.keyboard.press('ControlOrMeta+f');
  await input(page).fill('lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  await page.getByRole('button', { name: /Match case/ }).click();
  await page.mouse.move(0, 0);
  // The bar is content-sized, so font metrics shift its width by a pixel or two between platforms;
  // pin it so the snapshot size is stable and maxDiffPixelRatio only has to absorb glyph differences.
  await page.addStyleTag({ content: '.vsc-find { box-sizing: border-box; width: 410px; }' });
  await expect(bar(page)).toHaveScreenshot('find-bar.png', { maxDiffPixelRatio: 0.05 });
});
