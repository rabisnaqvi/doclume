import { readFileSync } from 'node:fs';

import { expect, test, type Page } from '@playwright/test';

const markdown = readFileSync('tests/fixtures/search.md', 'utf8');

// "lantern" appears 7 times (case-insensitive) in the fixture, 6 of them in lowercase.
const LANTERN_HITS = 7;

test.beforeEach(async ({ page }) => {
  await page.addInitScript((md) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'manual' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown: md, name: 'search.md' }));
  }, markdown);
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('article.markdown h1')).toBeVisible();
});

const searchInput = (page: Page) => page.getByRole('searchbox', { name: 'Find in document' });
const status = (page: Page) => page.locator('.search__count');
const highlightCount = (page: Page) =>
  page.evaluate(() => {
    const css = CSS as unknown as { highlights: Map<string, { size: number }> };
    return css.highlights.get('doclume-search')?.size ?? 0;
  });

async function find(page: Page, query: string): Promise<void> {
  await searchInput(page).fill(query);
}

test('Cmd/Ctrl+F focuses the in-app search first, then falls through to the browser', async ({ page }) => {
  await page.evaluate(() => {
    const w = window as unknown as { __prevented: boolean[] };
    w.__prevented = [];
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') w.__prevented.push(e.defaultPrevented);
    });
  });

  await page.keyboard.press('ControlOrMeta+f');
  await expect(searchInput(page)).toBeFocused();
  await page.keyboard.press('ControlOrMeta+f');

  const prevented = await page.evaluate(() => (window as unknown as { __prevented: boolean[] }).__prevented);
  expect(prevented).toEqual([true, false]);
});

test('highlights hits, counts them and steps with Enter / Shift+Enter', async ({ page }) => {
  await find(page, 'lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  expect(await highlightCount(page)).toBe(LANTERN_HITS);

  await searchInput(page).press('Enter');
  await expect(status(page)).toHaveText(`2 of ${LANTERN_HITS}`);
  await searchInput(page).press('Shift+Enter');
  await searchInput(page).press('Shift+Enter');
  await expect(status(page)).toHaveText(`${LANTERN_HITS} of ${LANTERN_HITS}`);
});

test('does not mutate the rendered DOM', async ({ page }) => {
  const before = await page.locator('article.markdown').innerHTML();
  await find(page, 'lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  expect(await page.locator('article.markdown').innerHTML()).toBe(before);
  expect(await page.locator('article.markdown mark').count()).toBe(0);
});

test('matches across inline markup, code blocks and table cells', async ({ page }) => {
  await find(page, 'lantern glow');
  await expect(status(page)).toHaveText('1 of 2');

  await find(page, 'console.log');
  await expect(status(page)).toHaveText('1 of 1');
});

test('case, whole-word and regex toggles', async ({ page }) => {
  await find(page, 'Lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  await page.getByRole('button', { name: /Match case/ }).click();
  await expect(status(page)).toHaveText('1 of 1');

  await page.getByRole('button', { name: /Match case/ }).click();
  await find(page, 'lamp');
  await expect(status(page)).toHaveText('1 of 4');
  await page.getByRole('button', { name: /Match whole word/ }).click();
  await expect(status(page)).toHaveText('1 of 2');

  await page.getByRole('button', { name: /Match whole word/ }).click();
  await page.getByRole('button', { name: /regular expression/ }).click();
  await find(page, 'lamp\\w+');
  await expect(status(page)).toHaveText('1 of 2');
});

test('Alt shortcuts toggle options while the field is focused', async ({ page }) => {
  await find(page, 'Lantern');
  await searchInput(page).press('Alt+KeyC');
  await expect(page.getByRole('button', { name: /Match case/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(status(page)).toHaveText('1 of 1');
});

test('an invalid regex shows an error state instead of hits', async ({ page }) => {
  await page.getByRole('button', { name: /regular expression/ }).click();
  await find(page, '(');
  await expect(status(page)).toHaveText('Invalid pattern');
  await expect(page.locator('.search')).toHaveClass(/search--error/);
  expect(await highlightCount(page)).toBe(0);
});

test('a catastrophic regex reports "Pattern too slow" instead of freezing the page', async ({ page }) => {
  await page.getByRole('button', { name: 'Paste' }).click();
  await page.locator('.modal__textarea').fill(`# Slow\n\n${'a'.repeat(40)}!\n`);
  await page.getByRole('button', { name: 'Render' }).click();
  await expect(page.locator('article.markdown h1')).toHaveText('Slow');
  await page.getByRole('button', { name: /regular expression/ }).click();
  await find(page, '(a+)+$');
  await expect(status(page)).toHaveText('Pattern too slow', { timeout: 5000 });

  // Still responsive, and a sane pattern works again.
  await find(page, 'a+');
  await expect(status(page)).toHaveText('1 of 1');
});

test('reports "No results" for a miss', async ({ page }) => {
  await find(page, 'zzzzzz');
  await expect(status(page)).toHaveText('No results');
});

test('searches mermaid diagram text once the diagram has rendered', async ({ page }) => {
  await expect(page.locator('article.markdown .mermaid svg')).toBeVisible();
  await find(page, 'Beacon');
  await expect(status(page)).toHaveText('1 of 1');

  const inSvg = await page.evaluate(() => {
    const css = CSS as unknown as { highlights: Map<string, Set<Range>> };
    const [range] = [...(css.highlights.get('doclume-search') ?? [])];
    return Boolean(range?.startContainer.parentElement?.closest('svg'));
  });
  expect(inSvg).toBe(true);
});

test('opens a collapsed <details> around the active hit and restores it on clear', async ({ page }) => {
  const details = page.locator('article.markdown details');
  await expect(details).not.toHaveAttribute('open', '');

  await find(page, 'hiddenword');
  await expect(status(page)).toHaveText('1 of 1');
  await expect(details).toHaveAttribute('open', '');

  await searchInput(page).press('Escape');
  await expect(status(page)).toHaveText('');
  await expect(details).not.toHaveAttribute('open', '');
});

test('Escape clears the query and the highlights', async ({ page }) => {
  await find(page, 'lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  await searchInput(page).press('Escape');
  await expect(searchInput(page)).toHaveValue('');
  await expect.poll(() => highlightCount(page)).toBe(0);
});

test('draws non-interactive scrollbar ticks for hits', async ({ page }) => {
  await find(page, 'lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  const ticks = page.locator('.find-ticks__tick');
  await expect.poll(() => ticks.count()).toBeGreaterThan(1);
  await expect(page.locator('.find-ticks__tick--active')).toHaveCount(1);
  await expect(page.locator('.find-ticks')).toHaveCSS('pointer-events', 'none');
});

test('clears the query when a different document loads', async ({ page }) => {
  await find(page, 'lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  await page.getByRole('button', { name: 'Paste' }).click();
  await page.locator('.modal__textarea').fill('# Another doc\n\nNothing to see.');
  await page.getByRole('button', { name: 'Render' }).click();
  await expect(page.locator('article.markdown h1')).toHaveText('Another doc');
  await expect(searchInput(page)).toHaveValue('');
});

test('find-bar visual', async ({ page }) => {
  await find(page, 'lantern');
  await expect(status(page)).toHaveText(`1 of ${LANTERN_HITS}`);
  await page.getByRole('button', { name: /Match case/ }).click();
  await page.mouse.move(0, 0);
  await expect(page.locator('.search')).toHaveScreenshot('find-bar.png', { maxDiffPixelRatio: 0.05 });
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('toggles wrap beneath the field in the search panel', async ({ page }) => {
    await page.getByRole('button', { name: 'Find in document' }).click();
    const input = searchInput(page);
    await expect(input).toBeVisible();

    const toggle = page.getByRole('button', { name: /Match case/ });
    await expect(toggle).toBeVisible();
    const inputBox = await input.boundingBox();
    const toggleBox = await toggle.boundingBox();
    expect(toggleBox!.y).toBeGreaterThan(inputBox!.y + inputBox!.height - 2);
  });
});
