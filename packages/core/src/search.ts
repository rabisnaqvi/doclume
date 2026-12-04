/**
 * In-document find engine shared by the web app and the VS Code webview.
 *
 * - Matches over *visible* text, grouped per block element so inline markup
 *   does not break a match (`hello **world**` matches "hello world").
 * - Returns live DOM `Range`s; highlighting uses the CSS Custom Highlight API,
 *   so the rendered DOM is never mutated (works on mermaid SVG text too).
 */

export interface FindOptions {
  caseSensitive: boolean;
  wholeWord: boolean;
  regex: boolean;
}

export interface FindResult {
  ranges: Range[];
  /** More than MAX_MATCHES hits existed; `ranges` holds the first MAX_MATCHES. */
  truncated: boolean;
  /** Set when the query could not be compiled (invalid regex). */
  error: string | null;
}

export interface FindTick {
  /** Vertical position as a 0..1 fraction of the document height. */
  top: number;
  active: boolean;
}

export const MAX_MATCHES = 5000;
export const MAX_TICKS = 200;
export const HIGHLIGHT_NAME = 'doclume-search';
export const HIGHLIGHT_ACTIVE_NAME = 'doclume-search-active';

export const DEFAULT_FIND_OPTIONS: FindOptions = {
  caseSensitive: false,
  wholeWord: false,
  regex: false,
};

export const EMPTY_FIND_RESULT: FindResult = { ranges: [], truncated: false, error: null };

const BLOCK_SELECTOR =
  'p,li,h1,h2,h3,h4,h5,h6,td,th,tr,pre,blockquote,dt,dd,dl,ul,ol,table,caption,figcaption,summary,details,div,section,article,header,footer';

/** SVG `<text>` is the unit inside mermaid diagrams: each label stays its own group. */
const GROUP_SELECTOR = `text,${BLOCK_SELECTOR}`;

/** Never searched: hidden duplicates, decorative icons, code-block chrome, non-visible SVG nodes. */
const EXCLUDE_SELECTOR = [
  '.katex-mathml',
  // KaTeX marks its visible `.katex-html` copy aria-hidden (the MathML copy is what screen readers use).
  '[aria-hidden="true"]:not(.katex-html)',
  '[hidden]',
  '.code-block__overlay',
  'script',
  'style',
  'svg title',
  'svg desc',
].join(',');

interface Part {
  node: Text | null;
  text: string;
  start: number;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildPattern(query: string, options: FindOptions): { re: RegExp | null; error: string | null } {
  if (!query.trim()) return { re: null, error: null };
  let source = options.regex ? query : escapeRegExp(query);
  // `\w` is ASCII-only. Literal queries can use Unicode word characters; user regexes keep their
  // current flags, since `u` rejects some patterns that work without it.
  const unicode = options.wholeWord && !options.regex;
  const word = unicode ? '[\\p{L}\\p{N}_]' : '\\w';
  if (options.wholeWord) source = `(?<!${word})(?:${source})(?!${word})`;
  try {
    const flags = (options.caseSensitive ? 'g' : 'gi') + (unicode ? 'u' : '');
    return { re: new RegExp(source, flags), error: null };
  } catch (err) {
    return { re: null, error: err instanceof Error ? err.message : 'Invalid pattern' };
  }
}

function groupOf(node: Text, root: Element): Element | null {
  const parent = node.parentElement;
  if (!parent) return null;
  const group = parent.closest(GROUP_SELECTOR);
  return group && root.contains(group) ? group : root;
}

function isExcluded(node: Text, root: Element): boolean {
  const parent = node.parentElement;
  if (!parent) return true;
  const hit = parent.closest(EXCLUDE_SELECTOR);
  return Boolean(hit && root.contains(hit));
}

function partIndexAt(parts: Part[], index: number): number {
  let lo = 0;
  let hi = parts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (parts[mid]!.start <= index) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

function toRange(doc: Document, parts: Part[], from: number, to: number): Range | null {
  let a = partIndexAt(parts, from);
  let b = partIndexAt(parts, to - 1);

  // A boundary that lands on a synthetic separator (`<br>`) moves to the nearest real text node.
  let startOffset = from - parts[a]!.start;
  while (a <= b && parts[a]!.node === null) {
    a++;
    startOffset = 0;
  }
  let endOffset = to - parts[b]!.start;
  while (b >= a && parts[b]!.node === null) {
    b--;
    if (b >= a) endOffset = parts[b]!.text.length;
  }
  if (a > b) return null;

  const range = doc.createRange();
  range.setStart(parts[a]!.node!, startOffset);
  range.setEnd(parts[b]!.node!, endOffset);
  return range;
}

interface Group {
  parts: Part[];
  /** The block's searchable text (whitespace normalised outside `<pre>`). */
  text: string;
}

/** Visible text of `root`, one entry per block element, with the text nodes it is made of. */
function collectGroups(root: Element): Group[] {
  const groups: Group[] = [];

  const flush = (group: Element | null, parts: Part[]): void => {
    if (!parts.length) return;
    const literal = Boolean(group?.closest('pre'));
    let text = '';
    for (const p of parts) {
      p.start = text.length;
      text += p.text;
    }
    if (!literal) text = text.replace(/[\n\r\t\f ]/g, ' ');
    groups.push({ parts, text });
  };

  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
  let group: Element | null = null;
  let parts: Part[] = [];

  let current: Node | null;
  while ((current = walker.nextNode())) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      // `<br>` separates words without contributing a text node.
      if ((current as Element).tagName === 'BR' && parts.length) {
        parts.push({ node: null, text: ' ', start: 0 });
      }
      continue;
    }
    const node = current as Text;
    if (!node.nodeValue || isExcluded(node, root)) continue;

    const g = groupOf(node, root);
    if (g !== group) {
      flush(group, parts);
      group = g;
      parts = [];
    }
    parts.push({ node, text: node.nodeValue, start: 0 });
  }
  flush(group, parts);
  return groups;
}

/** Find every match under `root`. Returned ranges are live: they follow DOM edits. */
export function findMatches(root: Element, query: string, options: FindOptions): FindResult {
  const { re, error } = buildPattern(query, options);
  if (error) return { ranges: [], truncated: false, error };
  if (!re) return EMPTY_FIND_RESULT;

  const doc = root.ownerDocument;
  const ranges: Range[] = [];

  for (const { parts, text } of collectGroups(root)) {
    re.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m[0].length === 0) {
        re.lastIndex++;
        continue;
      }
      if (ranges.length >= MAX_MATCHES) return { ranges, truncated: true, error: null };
      const range = toRange(doc, parts, m.index, m.index + m[0].length);
      if (range) ranges.push(range);
    }
  }
  return { ranges, truncated: false, error: null };
}

/* ---------- Catastrophic-regex guard ---------- */

/** `FindResult.error` when a regex exceeded its time budget. */
export const SLOW_PATTERN_ERROR = 'Pattern too slow';
export const REGEX_BUDGET_MS = 1000;

// Runs the pattern over the document text off the main thread, so a runaway regex can be abandoned.
const REGEX_WORKER_SOURCE = `onmessage = (e) => {
  const { source, flags, texts } = e.data;
  const re = new RegExp(source, flags);
  for (const text of texts) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null) if (!m[0].length) re.lastIndex++;
  }
  postMessage(true);
};`;

/**
 * Regex mode compiles user input, and `(a+)+$` can run for minutes. Dry-run the pattern in a Worker and
 * resolve `true` if it blows the budget (the worker is terminated). Resolves `false` when it finishes in
 * time, when regex mode is off, or when workers are unavailable.
 */
export function regexIsSlow(
  root: Element,
  query: string,
  options: FindOptions,
  budgetMs: number = REGEX_BUDGET_MS,
): Promise<boolean> {
  const { re } = options.regex ? buildPattern(query, options) : { re: null };
  if (!re || typeof Worker === 'undefined' || typeof Blob === 'undefined') return Promise.resolve(false);

  let worker: Worker;
  let url: string;
  try {
    url = URL.createObjectURL(new Blob([REGEX_WORKER_SOURCE], { type: 'text/javascript' }));
    worker = new Worker(url);
  } catch {
    return Promise.resolve(false); // e.g. a CSP without `worker-src blob:`
  }

  return new Promise<boolean>((resolve) => {
    const finish = (slow: boolean): void => {
      clearTimeout(timer);
      worker.terminate();
      URL.revokeObjectURL(url);
      resolve(slow);
    };
    const timer = setTimeout(() => finish(true), budgetMs);
    worker.onmessage = () => finish(false);
    worker.onerror = () => finish(false);
    worker.postMessage({
      source: re.source,
      flags: re.flags,
      texts: collectGroups(root).map((g) => g.text),
    });
  });
}

/* ---------- Highlight painting ---------- */

interface HighlightLike {
  priority: number;
}
type HighlightCtor = new (...ranges: Range[]) => HighlightLike;
type HighlightRegistryLike = {
  set(name: string, highlight: HighlightLike): unknown;
  delete(name: string): unknown;
};

function highlightRegistry(): HighlightRegistryLike | null {
  if (typeof CSS === 'undefined') return null;
  const registry = (CSS as unknown as { highlights?: HighlightRegistryLike }).highlights;
  return registry ?? null;
}

function highlightCtor(): HighlightCtor | null {
  const ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
  return ctor ?? null;
}

export function clearHighlights(): void {
  const registry = highlightRegistry();
  if (!registry) return;
  registry.delete(HIGHLIGHT_NAME);
  registry.delete(HIGHLIGHT_ACTIVE_NAME);
}

export function paintHighlights(ranges: Range[], activeIndex: number): void {
  const registry = highlightRegistry();
  const Ctor = highlightCtor();
  if (!registry || !Ctor) return;
  if (!ranges.length) {
    clearHighlights();
    return;
  }
  registry.set(HIGHLIGHT_NAME, new Ctor(...ranges));
  const active = ranges[activeIndex];
  if (active) {
    const highlight = new Ctor(active);
    highlight.priority = 1;
    registry.set(HIGHLIGHT_ACTIVE_NAME, highlight);
  } else {
    registry.delete(HIGHLIGHT_ACTIVE_NAME);
  }
}

/* ---------- Navigation helpers ---------- */

/** Open collapsed `<details>` around `range`; returns the ones it opened so the caller can restore them. */
export function openDetailsFor(range: Range): HTMLDetailsElement[] {
  const opened: HTMLDetailsElement[] = [];
  let el: Element | null =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as Element)
      : range.startContainer.parentElement;
  while (el) {
    const details = el.closest('details');
    if (!details) break;
    if (!details.open) {
      details.open = true;
      opened.push(details);
    }
    el = details.parentElement;
  }
  return opened;
}

export interface ScrollOptions {
  /** Pixels at the top covered by sticky chrome. Default 80. */
  topInset?: number;
  /** Pixels at the bottom to keep clear. Default 40. */
  bottomInset?: number;
}

export function rangeRect(range: Range): DOMRect | null {
  if (typeof range.getBoundingClientRect !== 'function') return null;
  let rect = range.getBoundingClientRect();
  if (rect.width === 0 && rect.height === 0) {
    const node = range.startContainer;
    const el = node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement;
    if (el) rect = el.getBoundingClientRect();
  }
  return rect;
}

export function scrollRangeIntoView(range: Range, options: ScrollOptions = {}): void {
  // A collapsed range lost its text to a re-render; scrolling to its fallback rect would jump to the top.
  if (range.collapsed) return;
  const win = range.startContainer.ownerDocument?.defaultView;
  const rect = rangeRect(range);
  if (!win || !rect) return;
  const topInset = options.topInset ?? 80;
  const bottomInset = options.bottomInset ?? 40;
  if (rect.top >= topInset && rect.bottom <= win.innerHeight - bottomInset) return;
  const reduced = typeof win.matchMedia === 'function' && win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  win.scrollTo({
    top: win.scrollY + rect.top - win.innerHeight * 0.3,
    behavior: reduced ? 'auto' : 'smooth',
  });
}

/** Bucketed scrollbar tick positions (at most MAX_TICKS, plus the active hit). */
export function computeTicks(ranges: Range[], activeIndex: number, doc: Document): FindTick[] {
  const view = doc.defaultView;
  const height = doc.documentElement.scrollHeight;
  if (!view || !height || !ranges.length) return [];

  const buckets = new Set<number>();
  const slots = MAX_TICKS - 1;
  ranges.forEach((range, i) => {
    if (i === activeIndex) return;
    const rect = rangeRect(range);
    if (!rect) return;
    const fraction = Math.min(1, Math.max(0, (rect.top + view.scrollY) / height));
    buckets.add(Math.round(fraction * slots));
  });

  const ticks: FindTick[] = Array.from(buckets)
    .sort((a, b) => a - b)
    .map((bucket) => ({ top: bucket / slots, active: false }));

  const activeRect = ranges[activeIndex] ? rangeRect(ranges[activeIndex]!) : null;
  if (activeRect) {
    ticks.push({
      top: Math.min(1, Math.max(0, (activeRect.top + view.scrollY) / height)),
      active: true,
    });
  }
  return ticks;
}

/** Screen-reader / counter text: "3 of 12", "No results", "Invalid pattern". */
export function describeFind(query: string, result: FindResult, index: number): string {
  if (!query.trim()) return '';
  if (result.error === SLOW_PATTERN_ERROR) return SLOW_PATTERN_ERROR;
  if (result.error) return 'Invalid pattern';
  if (!result.ranges.length) return 'No results';
  const total = result.truncated ? `${MAX_MATCHES}+` : String(result.ranges.length);
  return `${index + 1} of ${total}`;
}
