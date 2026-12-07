import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

const scrollableMarkdown = readFileSync('tests/fixtures/scrollable-code.md', 'utf8');
const mermaidMarkdown = readFileSync('tests/fixtures/mermaid.md', 'utf8');
const resizableTableMarkdown = readFileSync('tests/fixtures/resizable-table.md', 'utf8');

test('keeps code block controls pinned while scrolling horizontally', async ({ page }) => {
  await page.addInitScript((markdown) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'manual' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'scrollable-code.md' }));
  }, scrollableMarkdown);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const reader = page.locator('main.reader');
  const codeBlock = reader.locator('article.markdown pre').first();
  const overlay = codeBlock.locator('.code-block__overlay');
  const copyButton = codeBlock.locator('button.code-block__copy');
  const copyIcon = codeBlock.locator('.code-block__copy-icon');
  const languageLabel = codeBlock.locator('.code-block__label');
  const scroll = codeBlock.locator('.code-block__scroll').first();

  await expect(overlay).toBeVisible();
  await expect(copyIcon).toBeVisible();
  await expect(languageLabel).toHaveText('typescript');
  await expect(copyButton).toHaveText('Copy');

  const overlayBox = await overlay.boundingBox();
  const scrollBox = await scroll.boundingBox();
  expect(overlayBox).not.toBeNull();
  expect(scrollBox).not.toBeNull();
  expect(Math.abs((overlayBox?.x ?? 0) - (scrollBox?.x ?? 0))).toBeLessThan(4);
  expect((overlayBox?.y ?? 0)).toBeLessThan((scrollBox?.y ?? 0));

  const before = await copyButton.boundingBox();

  await scroll.evaluate((el) => {
    const node = el as HTMLElement;
    node.scrollLeft = Math.min(240, Math.max(0, node.scrollWidth - node.clientWidth));
  });

  const after = await copyButton.boundingBox();
  await expect(copyButton).toBeVisible();
  expect(Math.abs((after?.x ?? 0) - (before?.x ?? 0))).toBeLessThan(5);
});

test.describe('mobile code blocks', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('lays code block controls out in flow on touch screens', async ({ page }) => {
    await page.addInitScript((markdown) => {
      localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'manual' }));
      localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'scrollable-code.md' }));
    }, scrollableMarkdown);

    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);

    const codeBlock = page.locator('article.markdown pre').first();
    const overlay = codeBlock.locator('.code-block__overlay');
    const copyButton = codeBlock.locator('button.code-block__copy');
    const copyIcon = codeBlock.locator('.code-block__copy-icon');
    const languageLabel = codeBlock.locator('.code-block__label');
    const scroll = codeBlock.locator('.code-block__scroll').first();

    await expect(overlay).toBeVisible();
    await expect(copyIcon).toBeVisible();
    await expect(copyButton).toHaveText('Copy');
    await expect(languageLabel).toHaveText('typescript');

    const overlayBox = await overlay.boundingBox();
    const scrollBox = await scroll.boundingBox();

    expect(overlayBox).not.toBeNull();
    expect(scrollBox).not.toBeNull();
    expect(Math.abs((overlayBox?.x ?? 0) - (scrollBox?.x ?? 0))).toBeLessThan(4);
    expect((overlayBox?.y ?? 0)).toBeLessThan((scrollBox?.y ?? 0));
  });
});

test('highlights only the resized column until the next click', async ({ page }) => {
  await page.addInitScript((markdown) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'manual' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'resizable-table.md' }));
  }, `# Column widths\n\n${resizableTableMarkdown}`);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const wrapper = page.locator('.markdown-table-wrap').first();
  const handle = wrapper.getByRole('separator', { name: 'Resize Name column' });
  const column = wrapper.getByRole('columnheader').first();
  const cellColors = () => wrapper.getByRole('row').evaluateAll((rows) =>
    rows.map((row) => Array.from((row as HTMLTableRowElement).cells, (cell) => getComputedStyle(cell).backgroundColor)),
  );
  await expect(handle).toBeVisible();
  await expect(wrapper).not.toHaveAttribute('data-scroll-right', '');

  const handleBox = await handle.boundingBox();
  const initialWidth = (await column.boundingBox())!.width;
  const initialColors = await cellColors();
  expect(handleBox).not.toBeNull();

  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x + 600, handleBox!.y + handleBox!.height / 2, { steps: 4 });

  const resizedColors = await cellColors();
  for (const [index, colors] of resizedColors.entries()) {
    expect(colors[0]).not.toBe(initialColors[index][0]);
    expect(colors.slice(1)).toEqual(initialColors[index].slice(1));
  }

  await page.mouse.up();

  expect((await column.boundingBox())!.width).toBeGreaterThan(initialWidth);
  expect(await wrapper.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
  await expect(wrapper).toHaveAttribute('data-scroll-right', '');
  expect(await cellColors()).toEqual(resizedColors);

  await page.getByRole('heading', { name: 'Column widths' }).click();
  expect(await cellColors()).toEqual(initialColors);
});

test('shows resize grips under their own labels before the user hovers', async ({ page }) => {
  await page.addInitScript((markdown) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'lamplight' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'resizable-table.md' }));
  }, resizableTableMarkdown);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const handles = page.locator('.markdown-table-wrap').getByRole('separator');
  await expect(handles).toHaveCount(3);

  for (const handle of await handles.all()) {
    await expect(handle).toBeVisible();
    const { gapBelowLabel, offsetFromLabel, glyph } = await handle.evaluate((element) => {
      const label = document.createRange();
      label.selectNode(element.closest('th')!.firstChild!);
      const labelBox = label.getBoundingClientRect();
      const gripBox = element.getBoundingClientRect();
      return {
        gapBelowLabel: gripBox.top - labelBox.bottom,
        offsetFromLabel: gripBox.left - labelBox.left,
        glyph: getComputedStyle(element, '::after').content,
      };
    });
    expect(gapBelowLabel).toBeGreaterThanOrEqual(0);
    expect(Math.abs(offsetFromLabel)).toBeLessThan(3);
    expect(glyph).toContain('↔');
  }
});

test('preserves neighboring widths when shrinking a column after the viewport changes', async ({ page }) => {
  await page.addInitScript((markdown) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'lamplight' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'widths.md' }));
  }, '| Name | Details | Status |\n| --- | --- | --- |\n| Alpha | Bravo | Charlie |');

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const table = page.getByRole('table');
  const handle = table.getByRole('separator', { name: 'Resize Name column' });
  await expect(handle).toBeVisible();
  await page.setViewportSize({ width: 490, height: 850 });

  const widths = () => table.getByRole('columnheader').evaluateAll((cells) =>
    cells.map((cell) => Math.round(cell.getBoundingClientRect().width)),
  );
  const [name, details, status] = await widths();

  await handle.press('Shift+ArrowLeft');
  expect(await widths()).toEqual([name - 32, details, status]);
  await expect(handle).toHaveAttribute('aria-valuetext', `${name - 32} pixels`);

  await handle.dblclick();
  expect(await widths()).toEqual([name, details, status]);
});

test('uses automatic widths when opening another Markdown document', async ({ page }) => {
  const markdown = '| Name | Details | Status |\n| --- | --- | --- |\n| Alpha | Bravo | Charlie |';
  await page.addInitScript((initialMarkdown) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'lamplight' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown: initialMarkdown, name: 'widths.md' }));
  }, markdown);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  const table = page.getByRole('table');
  const name = table.getByRole('columnheader').first();
  const handle = table.getByRole('separator', { name: 'Resize Name column' });
  const initialWidth = (await name.boundingBox())!.width;
  await handle.press('Shift+ArrowRight');
  expect((await name.boundingBox())!.width).toBeGreaterThan(initialWidth + 30);

  await page.locator('input[type="file"]').setInputFiles({
    name: 'widths.md',
    mimeType: 'text/markdown',
    buffer: Buffer.from(`Second document\n\n${markdown}`),
  });
  await expect(page.getByText('Second document')).toBeVisible();
  expect(Math.abs((await name.boundingBox())!.width - initialWidth)).toBeLessThan(2);
});

test('keeps long inline math scrollable inside a narrowed column', async ({ page }) => {
  const formula = String.raw`\frac{${Array.from({ length: 28 }, () => 'x').join('+')}}{y}`;
  await page.addInitScript((markdown) => {
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'math-table.md' }));
  }, `| Formula | Result |\n| --- | --- |\n| $${formula}$ | Ready |`);

  await page.goto('/');
  const table = page.getByRole('table');
  const math = table.locator('.math-inline').first();
  await expect(math.locator('.katex')).toBeVisible();
  const handle = table.getByRole('separator', { name: 'Resize Formula column' });
  for (let i = 0; i < 3; i++) await handle.press('Shift+ArrowLeft');

  const { scrollWidth, clientWidth, right, cellRight } = await math.evaluate((element) => {
    const cell = element.closest('td')!;
    return {
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
      right: element.getBoundingClientRect().right,
      cellRight: cell.getBoundingClientRect().right,
    };
  });
  expect(scrollWidth).toBeGreaterThan(clientWidth);
  expect(right).toBeLessThanOrEqual(cellRight);
});

test('renders Mermaid on first open', async ({ page }) => {
  await page.addInitScript((markdown) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'manual' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'mermaid.md' }));
  }, mermaidMarkdown);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const article = page.locator('article.markdown');
  const mermaid = article.locator('.mermaid').first();
  await expect(mermaid.locator('svg')).toBeVisible();
  await expect(mermaid).not.toContainText('flowchart TD');
  await page.addStyleTag({ content: 'article.markdown .mermaid { box-sizing: border-box !important; height: 374px !important; overflow: hidden !important; }' });
  await expect(mermaid).toHaveScreenshot('reader-mermaid.png', {
    maxDiffPixelRatio: 0.02,
  });
});

test('does not double-divider headings after horizontal rules', async ({ page }) => {
  await page.addInitScript((markdown) => {
    localStorage.setItem('doclume-prefs-v1', JSON.stringify({ theme: 'manual' }));
    localStorage.setItem('doclume-last-doc-v1', JSON.stringify({ markdown, name: 'divider.md' }));
  }, `# CARE GitLab-based code review workflow

**Date:** 2026-06-02  
**Status:** Draft  
**Scope:** CARE workflow only

---

## Goal

Move the CARE \`code-review\` stage from Jira comments to GitLab MR comments.`);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const article = page.locator('article.markdown');
  const goal = article.locator('h2').filter({ hasText: 'Goal' }).first();

  await expect(article.locator('hr')).toHaveCount(1);
  await expect(goal).toBeVisible();
  expect(await goal.evaluate((el) => {
    const style = getComputedStyle(el);
    return { borderTopWidth: style.borderTopWidth, borderBottomWidth: style.borderBottomWidth };
  })).toEqual({ borderTopWidth: '0px', borderBottomWidth: '0px' });
});

test('loads the sample document', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => undefined },
    });
  });
  await page.getByRole('button', { name: /try the sample/i }).click();

  const reader = page.locator('main.reader');
  const firstCodeBlock = reader.locator('article.markdown pre').first();
  const copyButton = firstCodeBlock.locator('button.code-block__copy');
  const languageLabel = firstCodeBlock.locator('.code-block__label');
  await page.addStyleTag({ content: ':root { --reader-width: 560px !important; }' });

  await expect(reader.locator('.reader__filename')).toHaveText('sample.md');
  await expect(reader.locator('article.markdown')).toBeVisible();
  const overlay = firstCodeBlock.locator('.code-block__overlay');
  const copyIcon = firstCodeBlock.locator('.code-block__copy-icon');

  await expect(overlay).toBeVisible();
  await expect(copyIcon).toBeVisible();
  await expect(copyButton).toBeVisible();
  await expect(languageLabel).toHaveText('typescript');
  await expect(firstCodeBlock).toHaveScreenshot('reader-sample-code-block.png', {
    maxDiffPixelRatio: 0.07,
  });
  await page.addStyleTag({ content: 'article.markdown .mermaid { box-sizing: border-box !important; height: 374px !important; overflow: hidden !important; }' });
  await page.addStyleTag({ content: 'main.reader { height: 1400px !important; overflow: hidden !important; }' });
  await page.addStyleTag({ content: `
    .topbar {
      display: none !important;
    }
  ` });

  await expect(reader).toHaveScreenshot('reader-sample.png', { maxDiffPixelRatio: 0.11 });

  await copyButton.focus();
  await expect(copyButton).toBeFocused();
  await expect(copyButton).toBeVisible();

  await copyButton.click();
  await expect(copyButton).toHaveText('Copied ✓');
  await expect(reader.locator('article.markdown .mermaid svg')).toHaveCount(2);
});
