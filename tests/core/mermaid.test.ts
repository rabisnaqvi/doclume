import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderMermaidDiagrams, MERMAID_RENDERED_EVENT } from '../../packages/core/src/mermaid.js';

function mount(source: string): { root: HTMLElement; node: HTMLElement } {
  const root = document.createElement('div');
  root.innerHTML = `<div class="mermaid" data-src="${source}">${source}</div>`;
  document.body.appendChild(root);
  const node = root.querySelector<HTMLElement>('.mermaid')!;
  vi.spyOn(node, 'getBoundingClientRect').mockReturnValue({ width: 100, height: 100 } as DOMRect);
  return { root, node };
}

function runtime(render: (id: string, code: string) => Promise<{ svg: string }>) {
  return { initialize: () => undefined, parse: async () => undefined, render };
}

beforeEach(() => {
  document.body.innerHTML = '';
});

describe('renderMermaidDiagrams failure', () => {
  it('shows an error box with the message above the original source', async () => {
    const { root, node } = mount('graph TD\nA--&gt;B');
    await renderMermaidDiagrams(root, 'neutral', {
      runtime: runtime(async () => {
        throw new Error('Unable to preload CSS for /assets/index.css');
      }),
    });

    const box = node.querySelector('.mermaid__error');
    expect(box?.getAttribute('role')).toBe('alert');
    expect(box?.textContent).toContain('Diagram failed to render');
    expect(box?.textContent).toContain('Unable to preload CSS for /assets/index.css');
    expect(node.querySelector('.mermaid__source code')?.textContent).toBe('graph TD\nA-->B');
    expect(node.dataset.mermaidError).toBe('true');
    // The error box comes before the source.
    expect(node.firstElementChild).toBe(box);
  });

  it('renders the message as text, not markup', async () => {
    const { root, node } = mount('graph TD\nA');
    await renderMermaidDiagrams(root, 'neutral', {
      runtime: runtime(async () => {
        throw new Error('<img src=x onerror=alert(1)>');
      }),
    });
    expect(node.querySelector('img')).toBeNull();
    expect(node.querySelector('.mermaid__error-message')?.textContent).toBe('<img src=x onerror=alert(1)>');
  });

  it('notifies search so it can re-resolve hits against the new content', async () => {
    const { root, node } = mount('graph TD\nA');
    const seen: Element[] = [];
    document.addEventListener(MERMAID_RENDERED_EVENT, (e) => seen.push(e.target as Element), { once: true });
    await renderMermaidDiagrams(root, 'neutral', {
      runtime: runtime(async () => {
        throw new Error('boom');
      }),
    });
    expect(seen).toEqual([node]);
  });

  it('leaves the node untouched when the render was aborted', async () => {
    const { root, node } = mount('graph TD\nA');
    const ac = new AbortController();
    await renderMermaidDiagrams(root, 'neutral', {
      signal: ac.signal,
      runtime: runtime(async () => {
        ac.abort();
        throw new Error('aborted mid-render');
      }),
    });
    expect(node.querySelector('.mermaid__error')).toBeNull();
    expect(node.dataset.mermaidError).toBeUndefined();
  });

  it('does not touch diagrams that render', async () => {
    const { root, node } = mount('graph TD\nA');
    await renderMermaidDiagrams(root, 'neutral', {
      runtime: runtime(async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>ok</text></svg>' })),
    });
    expect(node.querySelector('svg')).not.toBeNull();
    expect(node.querySelector('.mermaid__error')).toBeNull();
  });
});
