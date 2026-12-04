import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { renderDocument, THEMES, type Theme } from '@doclume/core';
import {
  findMatches,
  buildPattern,
  regexIsSlow,
  scrollRangeIntoView,
  SLOW_PATTERN_ERROR,
  describeFind,
  openDetailsFor,
  paintHighlights,
  clearHighlights,
  computeTicks,
  DEFAULT_FIND_OPTIONS,
  EMPTY_FIND_RESULT,
  MAX_MATCHES,
  HIGHLIGHT_NAME,
  HIGHLIGHT_ACTIVE_NAME,
  type FindOptions,
} from '../../packages/core/src/search.js';
import { renderMermaidDiagrams, MERMAID_RENDERED_EVENT } from '../../packages/core/src/mermaid.js';

const opts = (over: Partial<FindOptions> = {}): FindOptions => ({ ...DEFAULT_FIND_OPTIONS, ...over });

describe('findMatches', () => {
  let root: HTMLElement;

  const mount = (html: string): HTMLElement => {
    root.innerHTML = html;
    return root;
  };
  const texts = (query: string, o: Partial<FindOptions> = {}): string[] =>
    findMatches(root, query, opts(o)).ranges.map((r) => r.toString());

  beforeEach(() => {
    root = document.createElement('article');
    document.body.appendChild(root);
  });

  it('matches case-insensitively by default and respects the case toggle', () => {
    mount('<p>Apple apple APPLE</p>');
    expect(texts('apple')).toEqual(['Apple', 'apple', 'APPLE']);
    expect(texts('apple', { caseSensitive: true })).toEqual(['apple']);
  });

  it('treats plain queries literally', () => {
    mount('<p>a.b a+b axb</p>');
    expect(texts('a.b')).toEqual(['a.b']);
    expect(texts('a+b')).toEqual(['a+b']);
  });

  it('whole-word skips substrings', () => {
    mount('<p>cat concat cat. category c++ c++x</p>');
    expect(texts('cat', { wholeWord: true })).toEqual(['cat', 'cat']);
    expect(texts('c++', { wholeWord: true })).toEqual(['c++']);
  });

  it('whole-word treats accented and non-latin letters as word characters in literal queries', () => {
    mount('<p>caf café uber über Straße straße 日本 日本語</p>');
    expect(texts('caf', { wholeWord: true })).toEqual(['caf']);
    expect(texts('uber', { wholeWord: true })).toEqual(['uber']);
    expect(texts('straße', { wholeWord: true })).toEqual(['Straße', 'straße']);
    expect(texts('日本', { wholeWord: true })).toEqual(['日本']);
  });

  it('supports regex, and reports invalid patterns without throwing', () => {
    mount('<p>v1 v22 v333</p>');
    expect(texts('v\\d{2,}', { regex: true })).toEqual(['v22', 'v333']);
    const bad = findMatches(root, '(', opts({ regex: true }));
    expect(bad.error).toBeTruthy();
    expect(bad.ranges).toEqual([]);
  });

  it('regex combines with whole-word', () => {
    mount('<p>foo foobar barfoo foo2</p>');
    expect(texts('foo\\w*', { regex: true, wholeWord: true })).toEqual(['foo', 'foobar', 'foo2']);
  });

  it('ignores zero-length regex matches and blank queries', () => {
    mount('<p>abc</p>');
    expect(texts('x*', { regex: true })).toEqual([]);
    expect(findMatches(root, '   ', opts())).toEqual(EMPTY_FIND_RESULT);
    expect(buildPattern('', opts()).re).toBeNull();
  });

  it('matches across inline markup within one block', () => {
    mount('<p>say hello <strong>big</strong> <em>wor</em>ld</p>');
    expect(texts('hello big world')).toEqual(['hello big world']);
  });

  it('treats soft line breaks as spaces but keeps code newlines literal', () => {
    mount('<p>first line\nsecond line</p><pre><code>foo\nbar</code></pre>');
    expect(texts('second line first')).toEqual([]);
    expect(texts('first line second')).toEqual(['first line\nsecond']);
    expect(texts('foo bar')).toEqual([]);
    expect(texts('foo\nbar')).toEqual(['foo\nbar']);
  });

  it('never matches across blocks, list nesting or <br>-less siblings', () => {
    mount('<p>alpha</p><p>beta</p><ul><li>one<ul><li>nested</li></ul>two</li></ul>');
    expect(texts('alphabeta')).toEqual([]);
    expect(texts('onenested')).toEqual([]);
    expect(texts('nestedtwo')).toEqual([]);
  });

  it('treats <br> as a word separator', () => {
    mount('<p>top<br>bottom</p>');
    expect(texts('topbottom')).toEqual([]);
    // The range spans the <br>, which has no text of its own.
    expect(texts('top bottom')).toEqual(['topbottom']);
    expect(texts('top')).toEqual(['top']);
    expect(texts('bottom')).toEqual(['bottom']);
  });

  it('excludes hidden duplicates, decorative icons and code-block chrome', () => {
    mount(`
      <p>formula <span class="katex"><span class="katex-mathml">secret</span><span class="katex-html">visible</span></span></p>
      <div class="admonition"><span aria-hidden="true">secret-icon</span><span>Note</span></div>
      <pre><div class="code-block__overlay"><span class="code-block__label">secretlang</span><button>secretcopy</button></div><code>code</code></pre>
    `);
    expect(texts('secret')).toEqual([]);
    expect(texts('visible')).toEqual(['visible']);
    expect(texts('Note')).toEqual(['Note']);
    expect(texts('code')).toEqual(['code']);
  });

  it('searches rendered KaTeX (its visible copy is aria-hidden) but not the MathML copy', async () => {
    const theme = THEMES.find((t) => t.id === 'manual')! as Theme;
    await renderDocument(root, 'Before $x^2 + \\alpha$ after', theme, new AbortController().signal);
    expect(root.querySelector('.katex-html')?.getAttribute('aria-hidden')).toBe('true');
    // The visible glyphs match; the hidden MathML duplicate would double the count.
    expect(findMatches(root, 'x', opts()).ranges).toHaveLength(1);
    expect(texts('Before')).toEqual(['Before']);
  });

  it('searches SVG text one label at a time and ignores style/title nodes', () => {
    mount(`
      <div class="mermaid"><svg>
        <title>hidden-title</title>
        <style>.node { fill: red }</style>
        <text><tspan>Start</tspan></text>
        <text><tspan>End</tspan></text>
      </svg></div>
    `);
    expect(texts('Start')).toEqual(['Start']);
    expect(texts('StartEnd')).toEqual([]);
    expect(texts('hidden-title')).toEqual([]);
    expect(texts('fill')).toEqual([]);
  });

  it('searches unrendered mermaid source text', () => {
    mount('<div class="mermaid" data-src="graph TD\nA[Login]-->B">graph TD\nA[Login]--&gt;B</div>');
    expect(texts('Login')).toEqual(['Login']);
  });

  it('caps hits at MAX_MATCHES and flags truncation', () => {
    mount(`<p>${'x '.repeat(MAX_MATCHES + 50)}</p>`);
    const result = findMatches(root, 'x', opts());
    expect(result.ranges).toHaveLength(MAX_MATCHES);
    expect(result.truncated).toBe(true);
  });

  it('returns live ranges that follow DOM edits', () => {
    mount('<p>find me</p>');
    const [range] = findMatches(root, 'me', opts()).ranges;
    root.querySelector('p')!.firstChild!.remove();
    expect(range!.collapsed).toBe(true);
  });
});

describe('openDetailsFor', () => {
  it('opens collapsed ancestors and reports only the ones it opened', () => {
    const root = document.createElement('div');
    root.innerHTML = '<details><summary>s</summary><details open><p>deep</p></details></details>';
    document.body.appendChild(root);
    const [range] = findMatches(root, 'deep', DEFAULT_FIND_OPTIONS).ranges;
    const outer = root.querySelector('details')!;
    const opened = openDetailsFor(range!);
    expect(opened).toEqual([outer]);
    expect(outer.open).toBe(true);
  });
});

describe('describeFind', () => {
  const range = document.createRange();
  it('describes each state', () => {
    expect(describeFind('', EMPTY_FIND_RESULT, -1)).toBe('');
    expect(describeFind('x', { ranges: [], truncated: false, error: 'bad' }, -1)).toBe('Invalid pattern');
    expect(describeFind('x', EMPTY_FIND_RESULT, -1)).toBe('No results');
    expect(describeFind('x', { ranges: [range, range, range], truncated: false, error: null }, 1)).toBe('2 of 3');
    expect(describeFind('x', { ranges: [range], truncated: true, error: null }, 0)).toBe(`1 of ${MAX_MATCHES}+`);
  });
});

describe('highlight painting', () => {
  const registry = new Map<string, { priority?: number; ranges: Range[] }>();

  beforeEach(() => {
    registry.clear();
    vi.stubGlobal('CSS', { highlights: registry });
    vi.stubGlobal(
      'Highlight',
      class {
        ranges: Range[];
        priority = 0;
        constructor(...ranges: Range[]) {
          this.ranges = ranges;
        }
      },
    );
  });
  afterEach(() => vi.unstubAllGlobals());

  it('registers all hits plus a higher-priority active hit', () => {
    const root = document.createElement('p');
    root.textContent = 'a a a';
    document.body.appendChild(root);
    const { ranges } = findMatches(root, 'a', DEFAULT_FIND_OPTIONS);

    paintHighlights(ranges, 1);
    expect(registry.get(HIGHLIGHT_NAME)!.ranges).toHaveLength(3);
    expect(registry.get(HIGHLIGHT_ACTIVE_NAME)!.ranges).toEqual([ranges[1]]);
    expect(registry.get(HIGHLIGHT_ACTIVE_NAME)!.priority).toBe(1);

    clearHighlights();
    expect(registry.size).toBe(0);
  });

  it('is a no-op when the API is unavailable', () => {
    vi.stubGlobal('CSS', {});
    expect(() => paintHighlights([], -1)).not.toThrow();
    expect(() => clearHighlights()).not.toThrow();
  });
});

describe('computeTicks', () => {
  it('buckets hits and emits the active hit separately', () => {
    const root = document.createElement('p');
    root.textContent = 'a a a a';
    document.body.appendChild(root);
    const { ranges } = findMatches(root, 'a', DEFAULT_FIND_OPTIONS);
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(1000);
    ranges.forEach((r, i) => {
      r.getBoundingClientRect = () => ({ top: i * 100, bottom: i * 100 + 10, width: 5, height: 10 }) as DOMRect;
    });

    const ticks = computeTicks(ranges, 2, document);
    expect(ticks.filter((t) => t.active)).toEqual([{ top: 0.2, active: true }]);
    expect(ticks.filter((t) => !t.active)).toHaveLength(3);
  });
});

describe('mermaid rendered event', () => {
  it('bubbles from the diagram node once its SVG replaces the source', async () => {
    const root = document.createElement('div');
    root.innerHTML = '<div class="mermaid" data-src="graph TD\nA-->B">graph TD\nA--&gt;B</div>';
    document.body.appendChild(root);
    const node = root.querySelector<HTMLElement>('.mermaid')!;
    vi.spyOn(node, 'getBoundingClientRect').mockReturnValue({ width: 100, height: 100 } as DOMRect);

    const seen: Element[] = [];
    document.addEventListener(MERMAID_RENDERED_EVENT, (e) => seen.push(e.target as Element), { once: true });

    await renderMermaidDiagrams(root, 'neutral', {
      runtime: {
        initialize: () => undefined,
        parse: async () => undefined,
        render: async () => ({ svg: '<svg xmlns="http://www.w3.org/2000/svg"><text>Rendered</text></svg>' }),
      },
    });

    expect(seen).toEqual([node]);
    expect(node.querySelector('text')?.textContent).toBe('Rendered');
  });
});

describe('scrollRangeIntoView', () => {
  it('does not scroll for a range collapsed by a re-render', () => {
    const scrollTo = vi.fn();
    (document.defaultView as { scrollTo: unknown }).scrollTo = scrollTo;
    (Range.prototype as { getBoundingClientRect: unknown }).getBoundingClientRect = () =>
      ({ top: -500, bottom: -480, width: 10, height: 10 }) as DOMRect;
    const p = document.createElement('p');
    p.textContent = 'gone';
    document.body.appendChild(p);
    const range = document.createRange();
    range.selectNodeContents(p);
    p.innerHTML = '<b>replaced</b>';
    expect(range.collapsed).toBe(true);

    scrollRangeIntoView(range);
    expect(scrollTo).not.toHaveBeenCalled();

    // A live range at the same off-screen position does scroll.
    const live = document.createRange();
    live.selectNodeContents(p.firstChild!);
    scrollRangeIntoView(live);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
  });
});

describe('regexIsSlow', () => {
  class FakeWorker {
    static last: FakeWorker | null = null;
    onmessage: (() => void) | null = null;
    onerror: (() => void) | null = null;
    terminated = false;
    posted: unknown = null;
    constructor() {
      FakeWorker.last = this;
    }
    postMessage(data: unknown): void {
      this.posted = data;
    }
    terminate(): void {
      this.terminated = true;
    }
  }

  const mountRoot = (): HTMLElement => {
    const el = document.createElement('div');
    el.innerHTML = '<p>aaaa</p><p>bbb</p>';
    document.body.appendChild(el);
    return el;
  };

  beforeEach(() => {
    vi.useFakeTimers();
    FakeWorker.last = null;
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:x', revokeObjectURL: () => undefined }));
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('terminates the worker and reports slow once the budget is spent', async () => {
    const result = regexIsSlow(mountRoot(), '(a+)+$', opts({ regex: true }), 500);
    expect(FakeWorker.last!.posted).toMatchObject({ source: '(a+)+$', texts: ['aaaa', 'bbb'] });
    vi.advanceTimersByTime(500);
    await expect(result).resolves.toBe(true);
    expect(FakeWorker.last!.terminated).toBe(true);
  });

  it('reports fast when the worker answers in time', async () => {
    const result = regexIsSlow(mountRoot(), 'a+', opts({ regex: true }), 500);
    FakeWorker.last!.onmessage!();
    await expect(result).resolves.toBe(false);
    expect(FakeWorker.last!.terminated).toBe(true);
  });

  it('skips the check outside regex mode and without Worker support', async () => {
    await expect(regexIsSlow(mountRoot(), 'a+', opts(), 500)).resolves.toBe(false);
    expect(FakeWorker.last).toBeNull();
    vi.stubGlobal('Worker', undefined);
    await expect(regexIsSlow(mountRoot(), 'a+', opts({ regex: true }), 500)).resolves.toBe(false);
  });

  it('describes the timeout', () => {
    expect(describeFind('x', { ranges: [], truncated: false, error: SLOW_PATTERN_ERROR }, -1)).toBe('Pattern too slow');
  });
});
