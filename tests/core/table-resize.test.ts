import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { renderDocument, THEMES } from '@doclume/core';
import type { Theme } from '@doclume/core';

const light = THEMES.find((theme) => theme.id === 'manual')! as Theme;

describe('table column resizing', () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
  });

  afterEach(() => {
    container.remove();
  });

  it('adds accessible resize handles when a Markdown table is rendered', async () => {
    await renderDocument(container, '| Name | Value |\n| --- | --- |\n| A | B |', light, new AbortController().signal);

    const handles = container.querySelectorAll('.markdown-table__resize-handle');
    expect(handles).toHaveLength(2);
    expect(handles[0].getAttribute('role')).toBe('separator');
    expect(handles[0].getAttribute('aria-orientation')).toBe('vertical');
    expect(handles[0].getAttribute('aria-label')).toBe('Resize Name column');
    expect(handles[0].getAttribute('tabindex')).toBe('0');
  });

  it('leaves raw HTML tables unchanged when a document is rendered', async () => {
    await renderDocument(
      container,
      '<table><tr><th>Name</th><th>Value</th></tr><tr><td>A</td><td>B</td></tr></table>',
      light,
      new AbortController().signal,
    );

    expect(container.querySelector('.markdown-table__resize-handle')).toBeNull();
  });

  it('changes the selected column width when a handle is dragged', async () => {
    await renderDocument(container, '| Name | Value |\n| --- | --- |\n| A | B |', light, new AbortController().signal);
    const handle = container.querySelector<HTMLElement>('.markdown-table__resize-handle')!;

    handle.dispatchEvent(new PointerEvent('pointerdown', { pointerId: 1, isPrimary: true, clientX: 100 }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 2, clientX: 250 }));
    handle.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 2 }));
    expect(handle.getAttribute('aria-valuetext')).toBe('80 pixels');

    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 140 }));
    handle.dispatchEvent(new PointerEvent('pointerup', { pointerId: 1 }));
    handle.dispatchEvent(new PointerEvent('pointermove', { pointerId: 1, clientX: 200 }));
    expect(handle.getAttribute('aria-valuetext')).toBe('120 pixels');
  });

  it('changes the selected column by 8px or 32px when the handle is focused', async () => {
    await renderDocument(container, '| Name | Value |\n| --- | --- |\n| A | B |', light, new AbortController().signal);
    const handle = container.querySelector<HTMLElement>('.markdown-table__resize-handle')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    expect(handle.getAttribute('aria-valuetext')).toBe('88 pixels');

    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight', shiftKey: true }));
    expect(handle.getAttribute('aria-valuetext')).toBe('120 pixels');
    expect(Number(handle.getAttribute('aria-valuenow'))).toBe(60);
  });

  it('clamps a resized column to 80px and resets it on double-click', async () => {
    await renderDocument(
      container,
      '| Name | Value |\n| --- | --- |\n| A longer value | B |',
      light,
      new AbortController().signal,
    );
    const handle = container.querySelector<HTMLElement>('.markdown-table__resize-handle')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowLeft', shiftKey: true }));
    expect(handle.getAttribute('aria-valuetext')).toBe('80 pixels');

    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));
    handle.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(handle.getAttribute('aria-valuetext')).toBe('80 pixels');
  });

  it('preserves widths when the same preview container renders the document again', async () => {
    await renderDocument(container, '| Name | Value |\n| --- | --- |\n| A | B |', light, new AbortController().signal);
    const handle = container.querySelector<HTMLElement>('.markdown-table__resize-handle')!;
    handle.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'ArrowRight' }));

    await renderDocument(
      container,
      '| Name | Value |\n| --- | --- |\n| Updated | B |',
      light,
      new AbortController().signal,
    );

    expect(container.querySelector('.markdown-table__resize-handle')?.getAttribute('aria-valuetext')).toBe('88 pixels');
  });
});
