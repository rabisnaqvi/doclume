import { readFileSync } from 'node:fs';

import { expect, test } from '@playwright/test';

const viewerMarkdown = readFileSync('tests/fixtures/basic.md', 'utf8');
const scrollableMarkdown = readFileSync('tests/fixtures/scrollable-code.md', 'utf8');
const mermaidMarkdown = readFileSync('tests/fixtures/mermaid.md', 'utf8');
const resizableTableMarkdown = readFileSync('tests/fixtures/resizable-table.md', 'utf8');

test.beforeEach(async ({ page }) => {
  await page.addInitScript((markdown) => {
    (globalThis as any).__DOCLUME_INIT__ = {
      markdown,
      theme: 'manual',
    };
    (globalThis as any).acquireVsCodeApi = () => ({ postMessage() {} });
  }, viewerMarkdown);
});

test('keeps code block controls pinned while scrolling horizontally', async ({ page }) => {
  await page.addInitScript((markdown) => {
    (globalThis as any).__DOCLUME_INIT__ = {
      markdown,
      theme: 'manual',
    };
    (globalThis as any).acquireVsCodeApi = () => ({ postMessage() {} });
  }, scrollableMarkdown);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => undefined },
    });
  });

  const article = page.locator('article.markdown');
  const codeBlock = article.locator('pre').first();
  const copyButton = article.locator('button.code-block__copy').first();
  const overlay = codeBlock.locator('.code-block__overlay').first();
  const copyIcon = codeBlock.locator('.code-block__copy-icon').first();
  const languageLabel = codeBlock.locator('.code-block__label').first();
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

  const before = await copyButton.boundingBox();

  await scroll.evaluate((el) => {
    const node = el as HTMLElement;
    node.scrollLeft = Math.min(240, Math.max(0, node.scrollWidth - node.clientWidth));
  });

  const after = await copyButton.boundingBox();
  await expect(copyButton).toBeVisible();
  expect(Math.abs((after?.x ?? 0) - (before?.x ?? 0))).toBeLessThan(5);

  await copyButton.click();
  await expect(copyButton).toHaveText('Copied ✓');
});

test('preserves a dragged column width when the Markdown preview updates', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate((markdown) => window.postMessage({ type: 'update', markdown }, '*'), resizableTableMarkdown);

  const wrapper = page.locator('.markdown-table-wrap').filter({
    has: page.getByRole('separator', { name: 'Resize Name column' }),
  });
  const handle = wrapper.getByRole('separator', { name: 'Resize Name column' });
  const column = wrapper.getByRole('columnheader').first();
  await expect(handle).toBeVisible();

  const handleBox = await handle.boundingBox();
  const initialWidth = (await column.boundingBox())!.width;
  expect(handleBox).not.toBeNull();

  await page.mouse.move(handleBox!.x + handleBox!.width / 2, handleBox!.y + handleBox!.height / 2);
  await page.mouse.down();
  await page.mouse.move(handleBox!.x + 600, handleBox!.y + handleBox!.height / 2, { steps: 4 });
  await page.mouse.up();

  const resizedWidth = (await column.boundingBox())!.width;
  expect(resizedWidth).toBeGreaterThan(initialWidth + 500);
  expect(await wrapper.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);

  await page.evaluate((markdown) => window.postMessage({ type: 'update', markdown }, '*'),
    `| One | Two | Three |\n| --- | --- | --- |\n| A | B | C |\n\n${resizableTableMarkdown.replace('Ready', 'Updated')}`);
  await expect(wrapper.getByRole('cell', { name: 'Updated' })).toBeVisible();
  expect((await column.boundingBox())!.width).toBeCloseTo(resizedWidth, 0);
});

test('renders Mermaid on first open', async ({ page }) => {
  await page.addInitScript((markdown) => {
    (globalThis as any).__DOCLUME_INIT__ = {
      markdown,
      theme: 'manual',
    };
    (globalThis as any).acquireVsCodeApi = () => ({ postMessage() {} });
  }, mermaidMarkdown);

  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const article = page.locator('article.markdown');
  const mermaid = article.locator('.mermaid').first();
  await expect(mermaid.locator('svg')).toBeVisible();
  await expect(mermaid).not.toContainText('flowchart TD');
  await page.addStyleTag({ content: 'article.markdown .mermaid { box-sizing: border-box !important; height: 373px !important; overflow: hidden !important; }' });
  await expect(mermaid).toHaveScreenshot('viewer-mermaid.png', {
    maxDiffPixelRatio: 0.02,
  });
});

test('renders the viewer content', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);
  await page.addStyleTag({ content: ':root { --reader-width: 560px !important; }' });

  const article = page.locator('article.markdown');

  await expect(article.locator('h1')).toHaveText('Basic document');
  await expect(article.locator('ul')).toBeVisible();
  const codeBlock = article.locator('pre').first();
  const overlay = codeBlock.locator('.code-block__overlay').first();
  const copyButton = article.locator('button.code-block__copy').first();
  const copyIcon = codeBlock.locator('.code-block__copy-icon').first();

  await expect(overlay).toBeVisible();
  await expect(copyIcon).toBeVisible();
  await expect(article.locator('.code-block__label')).toHaveText('typescript');
  await expect(copyButton).toHaveText('Copy');
  await expect(codeBlock).toHaveScreenshot('viewer-code-block.png', { maxDiffPixelRatio: 0.02 });
  await expect(page).toHaveScreenshot('viewer-content.png', {
    fullPage: true,
    maxDiffPixelRatio: 0.05,
  });
});

test('fades the edge of overflowing blocks only', async ({ page }) => {
  const markdown = readFileSync('tests/fixtures/scroll-affordance.md', 'utf8');
  await page.addInitScript((md) => {
    (globalThis as any).__DOCLUME_INIT__ = { markdown: md, theme: 'manual' };
    (globalThis as any).acquireVsCodeApi = () => ({ postMessage() {} });
  }, markdown);

  await page.setViewportSize({ width: 640, height: 900 });
  await page.goto('/');
  await page.evaluate(() => document.fonts.ready);

  const article = page.locator('article.markdown');
  const scrollers = article.locator('.markdown-table-wrap, .code-block__scroll, .math-block');
  await expect(scrollers).toHaveCount(6);
  const right = await scrollers.evaluateAll((els) => els.map((el) => el.hasAttribute('data-scroll-right')));
  expect(right).toEqual([true, true, true, false, false, false]);
});

test('renders template tags only when the host says the document is a template', async ({ page }) => {
  const source = '# {{ title }}\n\n{% if draft %}\n\nDraft.';
  await page.addInitScript((markdown) => {
    (globalThis as any).__DOCLUME_INIT__ = { markdown, kind: 'template', theme: 'manual' };
    (globalThis as any).acquireVsCodeApi = () => ({ postMessage() {} });
  }, source);

  await page.goto('/');
  const article = page.locator('article.markdown');
  await expect(article.locator('h1 .tpl-tag')).toHaveText('{{ title }}');
  await expect(article.locator('.tpl-block')).toHaveCount(1);

  await page.evaluate((markdown) => window.postMessage({ type: 'update', markdown, kind: 'markdown' }, '*'), source);
  await expect(article.locator('.tpl-tag, .tpl-block')).toHaveCount(0);
  await expect(article.locator('h1')).toHaveText('{{ title }}');

  await page.evaluate((markdown) => window.postMessage({ type: 'update', markdown, kind: 'template' }, '*'), source);
  await expect(article.locator('h1 .tpl-tag')).toHaveText('{{ title }}');
});
