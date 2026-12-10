import { marked, Renderer, type Tokens } from 'marked';
import markedFootnote from 'marked-footnote';
import { escapeHtml } from './sanitize.js';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import c from 'highlight.js/lib/languages/c';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import dockerfile from 'highlight.js/lib/languages/dockerfile';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import kotlin from 'highlight.js/lib/languages/kotlin';
import makefile from 'highlight.js/lib/languages/makefile';
import markdown from 'highlight.js/lib/languages/markdown';
import php from 'highlight.js/lib/languages/php';
import python from 'highlight.js/lib/languages/python';
import ruby from 'highlight.js/lib/languages/ruby';
import rust from 'highlight.js/lib/languages/rust';
import scss from 'highlight.js/lib/languages/scss';
import shell from 'highlight.js/lib/languages/shell';
import sql from 'highlight.js/lib/languages/sql';
import swift from 'highlight.js/lib/languages/swift';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import type { RenderOptions, TocEntry } from './types.js';
import { preprocessTemplate, renderTemplateCodespan, templateExtensions, withTemplateMode } from './template.js';
import {
  createHeadingSlugAllocator,
  stripFrontMatter,
  headingSlugInput,
  headingDisplayText,
  extractTocFromDom,
} from './toc.js';
import { sanitizeMarkdownHtml, sanitizeMarkdownLinkUrl, sanitizeMarkdownImageUrl } from './sanitize.js';

const KATEX_RENDER_OPTIONS = {
  throwOnError: false,
  trust: false,
  strict: 'ignore' as const,
};

/** Curated highlight.js grammars (core build); `bash` before `shell` (shell session embeds bash). */
const HIGHLIGHT_LANGUAGES: Array<[string, any]> = [
  ['bash', bash],
  ['c', c],
  ['cpp', cpp],
  ['csharp', csharp],
  ['css', css],
  ['diff', diff],
  ['dockerfile', dockerfile],
  ['go', go],
  ['java', java],
  ['javascript', javascript],
  ['json', json],
  ['kotlin', kotlin],
  ['makefile', makefile],
  ['markdown', markdown],
  ['php', php],
  ['python', python],
  ['ruby', ruby],
  ['rust', rust],
  ['scss', scss],
  ['shell', shell],
  ['sql', sql],
  ['swift', swift],
  ['typescript', typescript],
  ['xml', xml],
  ['yaml', yaml],
];

for (const [name, language] of HIGHLIGHT_LANGUAGES) {
  hljs.registerLanguage(name, language);
}

const LANGUAGE_ALIASES: Record<string, string> = {
  js: 'javascript',
  jsx: 'javascript',
  ts: 'typescript',
  tsx: 'typescript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  html: 'xml',
  xml: 'xml',
  md: 'markdown',
  py: 'python',
  docker: 'dockerfile',
  mk: 'makefile',
};

type KatexRuntime = {
  renderToString: (expression: string, options?: { displayMode?: boolean; throwOnError?: boolean }) => string;
};

let katexRuntime: KatexRuntime | null = null;
let katexPromise: Promise<KatexRuntime> | null = null;

export const MATH_READY_EVENT = 'doclume:math-ready';

export function subscribeWindowEvent(
  type: string,
  listener: EventListenerOrEventListenerObject,
  options?: boolean | AddEventListenerOptions,
): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(type, listener, options);
  return () => window.removeEventListener(type, listener, options);
}

function notifyMathReady(): void {
  if (typeof window === 'undefined') return;
  window.setTimeout(() => {
    try {
      window.dispatchEvent(new Event(MATH_READY_EVENT));
    } catch {
      // ignore
    }
  }, 0);
}

async function ensureKatex(): Promise<KatexRuntime> {
  if (katexRuntime) return katexRuntime;
  if (!katexPromise) {
    katexPromise = import('katex').then((mod) => {
      const runtime = ((mod as { default?: KatexRuntime }).default ?? mod) as KatexRuntime;
      katexRuntime = runtime;
      notifyMathReady();
      return runtime;
    }).catch((error) => {
      katexPromise = null;
      notifyMathReady();
      throw error;
    });
  }
  return katexPromise;
}


export interface MarkdownResult {
  html: string;
  toc: TocEntry[];
}

/* ── Extensions ── */

const mathBlock = {
  name: 'mathBlock',
  level: 'block' as const,
  start(src: string) { return src.search(/^\$\$/m); },
  tokenizer(src: string) {
    const match = /^\$\$([\s\S]+?)\$\$/.exec(src);
    if (match) return { type: 'mathBlock', raw: match[0], text: match[1].trim() };
  },
  renderer(token: Record<string, unknown>) {
    const text = token.text as string;
    if (!katexRuntime) {
      void ensureKatex().catch(() => {});
      return `<div class="math-block math-pending"><code>${escapeHtml(text)}</code></div>\n`;
    }
    try {
      return `<div class="math-block">${katexRuntime.renderToString(text, { ...KATEX_RENDER_OPTIONS, displayMode: true })}</div>\n`;
    } catch {
      return `<div class="math-block math-error"><code>${escapeHtml(text)}</code></div>\n`;
    }
  },
};

const mathInline = {
  name: 'mathInline',
  level: 'inline' as const,
  start(src: string) { return src.indexOf('$'); },
  tokenizer(src: string) {
    const match = /^\$([^$\n]+?)\$/.exec(src);
    if (match) return { type: 'mathInline', raw: match[0], text: match[1] };
  },
  renderer(token: Record<string, unknown>) {
    const text = token.text as string;
    if (!katexRuntime) {
      void ensureKatex().catch(() => {});
      return `<span class="math-inline math-pending"><code>${escapeHtml(text)}</code></span>`;
    }
    try {
      return `<span class="math-inline">${katexRuntime.renderToString(text, KATEX_RENDER_OPTIONS)}</span>`;
    } catch {
      return `<span class="math-inline math-error"><code>${escapeHtml(text)}</code></span>`;
    }
  },
};

interface DeflistItem { term: string; defs: string[] }

type AdmonitionKind = 'note' | 'tip' | 'important' | 'warning' | 'caution';

const ADMONITION_TYPES = new Set<AdmonitionKind>(['note', 'tip', 'important', 'warning', 'caution']);

const ADMONITION_META: Record<AdmonitionKind, { label: string; icon: string }> = {
  note: { label: 'NOTE', icon: 'i' },
  tip: { label: 'TIP', icon: '✦' },
  important: { label: 'IMPORTANT', icon: '!' },
  warning: { label: 'WARNING', icon: '▲' },
  caution: { label: 'CAUTION', icon: '⚠' },
};

function renderInlineMarkdown(text: string): string {
  return marked.parseInline(text) as string;
}

function stripBlockquotePrefix(line: string): string {
  if (line === '>') return '';
  return line.replace(/^>\s?/, '');
}

const deflist = {
  name: 'deflist',
  level: 'block' as const,
  start(src: string) { return src.search(/^[^\n]+\n:\s/m); },
  tokenizer(src: string) {
    const match = /^((?:[^\n]+\n(?::\s[^\n]*\n?)+)+)/.exec(src);
    if (!match) return;
    const raw = match[0];
    const items: DeflistItem[] = [];
    const lines = raw.split('\n');
    let i = 0;
    while (i < lines.length) {
      const term = lines[i++];
      if (!term) continue;
      const defs: string[] = [];
      while (i < lines.length && lines[i]?.startsWith(': ')) {
        defs.push(lines[i++].slice(2));
      }
      if (defs.length) items.push({ term, defs });
    }
    if (items.length) return { type: 'deflist', raw, items };
  },
  renderer(token: Record<string, unknown>) {
    const items = token.items as DeflistItem[];
    let html = '<dl>\n';
    for (const { term, defs } of items) {
      html += `<dt>${renderInlineMarkdown(term)}</dt>\n`;
      for (const def of defs) html += `<dd>${renderInlineMarkdown(def)}</dd>\n`;
    }
    return html + '</dl>\n';
  },
};

const admonition = {
  name: 'admonition',
  level: 'block' as const,
  start(src: string) { return src.search(/^>\s*\[!/m); },
  tokenizer(this: any, src: string) {
    const lines = src.split('\n');
    const firstLine = lines[0] ?? '';
    const firstMatch = /^>\s*\[!([A-Z]+)\]\s*(.*)$/i.exec(firstLine);
    if (!firstMatch) return;

    const kind = firstMatch[1]?.toLowerCase() as AdmonitionKind;
    if (!ADMONITION_TYPES.has(kind)) return;

    const rawLines: string[] = [];
    const bodyLines: string[] = [];

    for (const line of lines) {
      if (!line.startsWith('>')) break;
      rawLines.push(line);
      bodyLines.push(stripBlockquotePrefix(line));
    }

    if (!rawLines.length) return;

    const [, , firstBody = ''] = firstMatch;
    bodyLines[0] = firstBody;
    const body = bodyLines.join('\n').trim();

    return {
      type: 'admonition',
      raw: rawLines.join('\n'),
      kind,
      tokens: this.lexer.blockTokens(body),
    };
  },
  renderer(this: any, token: Record<string, unknown>) {
    const kind = token.kind as AdmonitionKind;
    const meta = ADMONITION_META[kind];
    const bodyHtml = this.parser.parse(token.tokens);
    return [
      `<div class="admonition admonition--${kind}">`,
      '  <div class="admonition__title">',
      `    <span class="admonition__icon" aria-hidden="true">${escapeHtml(meta.icon)}</span>`,
      `    <span class="admonition__label">${meta.label}</span>`,
      '  </div>',
      `  <div class="admonition__content">${bodyHtml}</div>`,
      '</div>',
      '',
    ].join('\n');
  },
};
function normalizeLanguage(lang: string | undefined): string | undefined {
  if (!lang) return undefined;
  const lowered = lang.toLowerCase();
  return LANGUAGE_ALIASES[lowered] ?? lowered;
}

function renderCodeBlock(code: string, lang: string | undefined): string {
  const normalized = normalizeLanguage(lang);
  if (normalized === 'mermaid') {
    const escaped = escapeHtml(code);
    return `<div class="mermaid" data-src="${escaped}">${escaped}</div>\n`;
  }

  const className = normalized && hljs.getLanguage(normalized) ? ` language-${normalized}` : '';

  if (className && normalized) {
    try {
      return `<pre><code class="hljs${className}">${hljs.highlight(code, { language: normalized, ignoreIllegals: true }).value}</code></pre>\n`;
    } catch {
      // fall through to auto-detection
    }
  }

  try {
    return `<pre><code class="hljs">${hljs.highlightAuto(code).value}</code></pre>\n`;
  } catch {
    return `<pre><code class="hljs">${escapeHtml(code)}</code></pre>\n`;
  }
}

// Per-parse heading collector. marked.parse() is synchronous, so a module-level slot is safe.
let headingState: { toc: TocEntry[]; nextSlug: (text: string) => string } | null = null;

let markedPipelineInitialized = false;

export function configureMarked(): void {
  if (markedPipelineInitialized) return;
  markedPipelineInitialized = true;

  marked.setOptions({ gfm: true, breaks: false });

  const renderer = new Renderer();
  // Call defaults on the live `this`: marked assigns `.parser` to its own renderer copy at parse time.
  const { table: defaultTable, link: defaultLink, image: defaultImage, codespan: defaultCodespan } = Renderer.prototype;

  renderer.code = function ({ text, lang }: Tokens.Code): string {
    return renderCodeBlock(text, lang);
  };

  renderer.codespan = function (this: Renderer, token: Tokens.Codespan): string {
    return renderTemplateCodespan(token.text) ?? defaultCodespan.call(this, token);
  };

  renderer.link = function (this: Renderer, token: Tokens.Link): string {
    return defaultLink.call(this, { ...token, href: sanitizeMarkdownLinkUrl(token.href) });
  };

  renderer.image = function (this: Renderer, token: Tokens.Image): string {
    return defaultImage.call(this, { ...token, href: sanitizeMarkdownImageUrl(token.href) });
  };

  renderer.table = function (this: Renderer, token: Tokens.Table): string {
    const inner = defaultTable.call(this, token);
    return `<div class="markdown-table-wrap">\n${inner}</div>\n`;
  };

  renderer.heading = function (this: Renderer, { tokens, depth }: Tokens.Heading): string {
    const text = this.parser.parseInline(tokens);
    const state = headingState;
    if (!state) return `<h${depth}>${text}</h${depth}>\n`;
    const slug = state.nextSlug(headingSlugInput(text));
    state.toc.push({ id: slug, level: depth, text: headingDisplayText(text) });
    return `<h${depth} id="${slug}">${text}</h${depth}>\n`;
  };

  marked.use({ renderer, extensions: [admonition, ...templateExtensions.block, mathBlock, mathInline, deflist, ...templateExtensions.inline] });
  marked.use(markedFootnote());
}

function parseMarkdownDocument(markdown: string, options: RenderOptions = {}): MarkdownResult {
  configureMarked();
  const body = stripFrontMatter(markdown);
  if (options.kind !== 'template') return parseMarkdownBody(body);
  return withTemplateMode(true, () => parseMarkdownBody(preprocessTemplate(body)));
}

function parseMarkdownBody(body: string): MarkdownResult {
  const toc: TocEntry[] = [];
  const nextSlug = createHeadingSlugAllocator();
  headingState = { toc, nextSlug };
  try {
    const rawHtml = marked.parse(body) as string;
    return { html: sanitizeMarkdownHtml(rawHtml), toc };
  } catch (e) {
    return {
      html: `<p style="color:var(--muted)">Could not render markdown: ${escapeHtml((e as Error).message)}</p>`,
      toc: [],
    };
  } finally {
    headingState = null;
  }
}

export function renderMarkdownWithMeta(markdown: string, options?: RenderOptions): MarkdownResult {
  return parseMarkdownDocument(markdown, options);
}

export function renderMarkdown(markdown: string, options?: RenderOptions): string {
  return parseMarkdownDocument(markdown, options).html;
}

export function extractToc(source: string | Element): TocEntry[] {
  if (typeof source === 'string') return parseMarkdownDocument(source).toc;
  return extractTocFromDom(source);
}

