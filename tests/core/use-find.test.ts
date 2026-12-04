import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { createElement, createRef, type RefObject } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { act } from 'react-dom/test-utils';
import { HIGHLIGHT_NAME, HIGHLIGHT_ACTIVE_NAME } from '../../packages/core/src/search.js';
import { MERMAID_RENDERED_EVENT } from '../../packages/core/src/mermaid.js';
import { useFind, findToggleForKey, FIND_TOGGLES, type FindApi, type UseFindOptions } from '../../packages/core/src/react.js';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('useFind', () => {
  let host: HTMLDivElement;
  let content: HTMLElement;
  let reactRoot: Root;
  let api: FindApi;
  const registry = new Map<string, { ranges: Range[] }>();

  const mountHook = (extra: Partial<UseFindOptions> = {}): void => {
    const rootRef = createRef<Element>() as RefObject<Element | null>;
    function Probe() {
      api = useFind({ rootRef, ...extra });
      return createElement('article', {
        ref: (el: HTMLElement | null) => {
          (rootRef as { current: Element | null }).current = el;
          if (el) content = el;
        },
        dangerouslySetInnerHTML: { __html: '<p>Apple pie, apple tart</p><div class="mermaid">graph TD\nA[Login]</div>' },
      });
    }
    act(() => reactRoot.render(createElement(Probe)));
  };

  // jsdom has no layout: give ranges an off-screen rect so a hit needs scrolling to.
  const stubScroll = (scrollTo: () => void): void => {
    (document.defaultView as { scrollTo: unknown }).scrollTo = scrollTo;
    (Range.prototype as { getBoundingClientRect: unknown }).getBoundingClientRect = () =>
      ({ top: -500, bottom: -480, width: 10, height: 10 }) as DOMRect;
  };

  const settle = (ms = 200): void => {
    act(() => {
      vi.advanceTimersByTime(ms);
    });
  };

  const type = (q: string): void => {
    act(() => api.setQuery(q));
    settle();
  };

  beforeEach(() => {
    vi.useFakeTimers();
    registry.clear();
    vi.stubGlobal('CSS', { highlights: registry });
    vi.stubGlobal('Highlight', class { ranges: Range[]; priority = 0; constructor(...r: Range[]) { this.ranges = r; } });
    host = document.createElement('div');
    document.body.appendChild(host);
    reactRoot = createRoot(host);
  });

  afterEach(() => {
    act(() => reactRoot.unmount());
    vi.useRealTimers();
    delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
    vi.unstubAllGlobals();
  });

  it('debounces typing, counts hits and paints highlights', () => {
    mountHook();
    act(() => api.setQuery('apple'));
    expect(api.count).toBe(0);
    settle();
    expect(api.count).toBe(2);
    expect(api.index).toBe(0);
    expect(api.status).toBe('1 of 2');
    expect(registry.get(HIGHLIGHT_NAME)!.ranges).toHaveLength(2);
    expect(registry.get(HIGHLIGHT_ACTIVE_NAME)!.ranges).toHaveLength(1);
  });

  it('wraps next / prev', () => {
    mountHook();
    type('apple');
    act(() => api.next());
    expect(api.index).toBe(1);
    act(() => api.next());
    expect(api.index).toBe(0);
    act(() => api.prev());
    expect(api.index).toBe(1);
  });

  it('stepWhenSettled advances once the pending search runs, even across a debounced re-run', () => {
    let enabled = false;
    const rootRef = createRef<Element>() as RefObject<Element | null>;
    function Probe() {
      api = useFind({ rootRef, enabled });
      return createElement('p', { ref: (el: HTMLElement | null) => ((rootRef as { current: Element | null }).current = el) }, 'apple apple apple');
    }
    act(() => reactRoot.render(createElement(Probe)));
    act(() => api.setQuery('apple'));
    settle();

    api.stepWhenSettled('next');
    enabled = true;
    act(() => reactRoot.render(createElement(Probe)));
    expect(api.settled).toBe(false);
    expect(api.status).toBe('');
    settle();
    expect(api.settled).toBe(true);
    expect(api.index).toBe(1);

    api.stepWhenSettled('prev');
    act(() => api.setQuery('apple '));
    settle();
    // 'apple ' has two hits: the pending "prev" wrapped from the first to the last.
    expect(api.count).toBe(2);
    expect(api.index).toBe(1);
    // ...and was consumed: the next search starts at the first hit again.
    act(() => api.setQuery('apple'));
    settle();
    expect(api.index).toBe(0);
  });

  it('re-runs when a toggle changes and resets to the first hit', () => {
    mountHook();
    type('Apple');
    act(() => api.next());
    expect(api.count).toBe(2);
    act(() => api.toggle('caseSensitive'));
    settle();
    expect(api.count).toBe(1);
    expect(api.index).toBe(0);
  });

  it('reports invalid regex and clears on empty query', async () => {
    mountHook();
    act(() => api.toggle('regex'));
    act(() => api.setQuery('('));
    await act(async () => {
      vi.advanceTimersByTime(200);
    });
    expect(api.status).toBe('Invalid pattern');
    expect(api.count).toBe(0);
    act(() => api.clear());
    settle();
    expect(api.status).toBe('');
    expect(registry.size).toBe(0);
    expect(api.options.regex).toBe(true);
  });

  it('keeps the query but drops highlights while disabled', () => {
    let enabled = true;
    const rootRef = createRef<Element>() as RefObject<Element | null>;
    function Probe() {
      api = useFind({ rootRef, enabled });
      return createElement('p', { ref: (el: HTMLElement | null) => ((rootRef as { current: Element | null }).current = el) }, 'apple apple');
    }
    act(() => reactRoot.render(createElement(Probe)));
    type('apple');
    expect(api.count).toBe(2);

    enabled = false;
    act(() => reactRoot.render(createElement(Probe)));
    settle();
    expect(api.query).toBe('apple');
    expect(api.count).toBe(0);
    expect(registry.size).toBe(0);

    enabled = true;
    act(() => reactRoot.render(createElement(Probe)));
    settle();
    expect(api.count).toBe(2);
  });

  it('re-resolves hits after a lazy mermaid diagram renders', () => {
    mountHook();
    type('login');
    expect(api.count).toBe(1);

    const node = content.querySelector('.mermaid')!;
    node.innerHTML = '<svg xmlns="http://www.w3.org/2000/svg"><text>Login</text><text>Login page</text></svg>';
    act(() => {
      node.dispatchEvent(new CustomEvent(MERMAID_RENDERED_EVENT, { bubbles: true }));
    });
    settle();
    expect(api.count).toBe(2);
  });

  it('keeps its place when content re-renders under an unchanged query', () => {
    let contentKey = 1;
    const rootRef = createRef<Element>() as RefObject<Element | null>;
    function Probe() {
      api = useFind({ rootRef, contentKey });
      return createElement('p', { ref: (el: HTMLElement | null) => ((rootRef as { current: Element | null }).current = el) }, 'apple apple');
    }
    act(() => reactRoot.render(createElement(Probe)));
    type('apple');
    act(() => api.next());
    expect(api.index).toBe(1);

    contentKey = 2;
    act(() => reactRoot.render(createElement(Probe)));
    settle();
    expect(api.count).toBe(2);
    expect(api.index).toBe(1);
  });

  it('re-runs immediately, not after the debounce, when content re-renders under an unchanged query', () => {
    let contentKey = 1;
    let text = 'apple apple';
    const rootRef = createRef<Element>() as RefObject<Element | null>;
    function Probe() {
      api = useFind({ rootRef, contentKey });
      return createElement('p', { ref: (el: HTMLElement | null) => ((rootRef as { current: Element | null }).current = el) }, text);
    }
    act(() => reactRoot.render(createElement(Probe)));
    type('apple');
    expect(api.count).toBe(2);

    contentKey = 2;
    text = 'apple apple apple';
    act(() => reactRoot.render(createElement(Probe)));
    settle(1);
    expect(api.count).toBe(3);
  });

  it('treats a re-run inside the debounce window as a new search and reveals its first hit', () => {
    const scrollTo = vi.fn();
    stubScroll(scrollTo);
    mountHook();
    type('apple');
    act(() => api.next());
    scrollTo.mockClear();

    act(() => api.setQuery('tart'));
    act(() => {
      vi.advanceTimersByTime(50);
    });
    act(() => {
      content.querySelector('.mermaid')!.dispatchEvent(new CustomEvent(MERMAID_RENDERED_EVENT, { bubbles: true }));
    });
    settle();
    expect(api.status).toBe('1 of 1');
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('Enter re-scrolls to the only hit', () => {
    const scrollTo = vi.fn();
    stubScroll(scrollTo);
    mountHook();
    type('pie');
    expect(api.count).toBe(1);
    scrollTo.mockClear();

    act(() => api.next());
    expect(scrollTo).toHaveBeenCalledTimes(1);
    act(() => api.prev());
    expect(scrollTo).toHaveBeenCalledTimes(2);
    // ...and the unconsumed scroll does not fire again on the next content re-run.
    act(() => {
      content.querySelector('.mermaid')!.dispatchEvent(new CustomEvent(MERMAID_RENDERED_EVENT, { bubbles: true }));
    });
    settle();
    expect(scrollTo).toHaveBeenCalledTimes(2);
  });

  it('closing the bar keeps the position, so reopening and stepping continues from it', () => {
    let enabled = true;
    const rootRef = createRef<Element>() as RefObject<Element | null>;
    function Probe() {
      api = useFind({ rootRef, enabled });
      return createElement('p', { ref: (el: HTMLElement | null) => ((rootRef as { current: Element | null }).current = el) }, 'apple apple apple apple apple');
    }
    act(() => reactRoot.render(createElement(Probe)));
    type('apple');
    act(() => api.next());
    act(() => api.next());
    expect(api.index).toBe(2);

    enabled = false;
    act(() => reactRoot.render(createElement(Probe)));
    settle();
    expect(api.count).toBe(0);

    api.stepWhenSettled('next');
    enabled = true;
    act(() => reactRoot.render(createElement(Probe)));
    settle();
    expect(api.index).toBe(3);
  });

  it('abandons a regex that runs past its time budget', async () => {
    class HangingWorker {
      onmessage = null;
      onerror = null;
      postMessage(): void {}
      terminate(): void {}
    }
    vi.stubGlobal('Worker', HangingWorker);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
    mountHook();
    act(() => api.toggle('regex'));
    act(() => api.setQuery('(a+)+$'));
    expect(api.settled).toBe(false);
    await act(async () => {
      vi.advanceTimersByTime(150 + 1000);
    });
    expect(api.settled).toBe(true);
    expect(api.status).toBe('Pattern too slow');
    expect(api.count).toBe(0);
  });
});

describe('findToggleForKey', () => {
  const key = (code: string, extra: object = {}) => ({ altKey: true, metaKey: false, ctrlKey: false, code, ...extra });

  it('maps Alt+C / Alt+W / Alt+R to their options and ignores everything else', () => {
    expect(findToggleForKey(key('KeyC'))).toBe('caseSensitive');
    expect(findToggleForKey(key('KeyW'))).toBe('wholeWord');
    expect(findToggleForKey(key('KeyR'))).toBe('regex');
    expect(findToggleForKey(key('KeyX'))).toBeNull();
    expect(findToggleForKey(key('KeyC', { ctrlKey: true }))).toBeNull();
    expect(findToggleForKey(key('KeyC', { altKey: false }))).toBeNull();
    expect(FIND_TOGGLES.map((t) => t.key)).toEqual(['caseSensitive', 'wholeWord', 'regex']);
  });
});
