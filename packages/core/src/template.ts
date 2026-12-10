/**
 * Jinja-family template tags (Nunjucks, Jinja, Liquid) shown as styled tokens.
 * Tags are never executed: `{{ }}` and inline `{% %}` become pills, a `{% %}`
 * alone on its line becomes a block marker (a table row inside tables),
 * comments are hidden and `{% raw %}` bodies render without tag handling.
 * Comments, raw and tags are marked tokenizers, so indented code and fences
 * are left alone. Inline code spans still show `{{ }}` / `{% %}` as pills,
 * since template engines run tags inside backticks too.
 */
import { Lexer, type TokenizerThis, type RendererThis, type Token } from 'marked';
import { escapeHtml } from './sanitize.js';

/** `{#id}` / `{#id .class}` heading attributes (kramdown, pandoc) are not comments. */
const COMMENT_OPEN = String.raw`\{#(?![\w:. -]+\})`;
const COMMENT =
  String.raw`${COMMENT_OPEN}[\s\S]*?#\}` +
  String.raw`|\{%-?\s*comment\s*-?%\}[\s\S]*?\{%-?\s*endcomment\s*-?%\}` +
  String.raw`|\{%-?\s*#[^\n]*?-?%\}`;
const RAW = String.raw`\{%-?\s*raw\s*-?%\}([\s\S]*?)\{%-?\s*endraw\s*-?%\}`;

const COMMENT_INLINE = new RegExp(`^(?:${COMMENT})`);
const COMMENT_BLOCK = new RegExp(String.raw`^ {0,3}(?:${COMMENT})[ \t]*(?:\n+|$)`);
const COMMENT_ANY = new RegExp(COMMENT, 'g');
const RAW_INLINE = new RegExp(`^${RAW}`);
const RAW_BLOCK = new RegExp(String.raw`^ {0,3}${RAW}[ \t]*(?:\n+|$)`);
const RAW_ANY = new RegExp(RAW, 'g');

/** Tag body: quoted strings match whole, so `{{ "}}" }}` is one tag. */
const BODY = String.raw`((?:"[^"\n]*"|'[^'\n]*'|[\s\S])*?)`;
const OUTPUT_TAG = new RegExp(String.raw`^\{\{-?${BODY}-?\}\}`);
const STATEMENT_TAG = new RegExp(String.raw`^\{%-?${BODY}-?%\}`);
const BLOCK_TAG = /^ {0,3}\{%-?((?:(?!%\})[^\n])*?)-?%\}[ \t]*(?:\n+|$)/;
const BLOCK_START = new RegExp(String.raw`^ {0,3}(?:\{%|${COMMENT_OPEN})`, 'm');

const FENCE = /^ {0,3}(`{3,}|~{3,})/;
const STANDALONE_TAG = /^( {0,3})(\{%-?(?:(?!%\})[^\n])*?-?%\})[ \t]*$/;
const TABLE_ROW = /^\s*\|/;
/** Openers of regions that may span lines, paired with what closes them. */
const REGION_OPENERS: Array<[RegExp, RegExp]> = [
  [/\{%-?\s*raw\s*-?%\}/g, /\{%-?\s*endraw\s*-?%\}/],
  [/\{%-?\s*comment\s*-?%\}/g, /\{%-?\s*endcomment\s*-?%\}/],
  [new RegExp(COMMENT_OPEN, 'g'), /#\}/],
];
const CODE_SPAN = /(`+)[^`][\s\S]*?\1/g;
const LINE_TAG = /\{\{[^\n]*?\}\}|\{%[^\n]*?%\}/g;

let templateMode = false;

/** Run `fn` with template tokenizing on or off; the marked extensions are inert while off. */
export function withTemplateMode<T>(active: boolean, fn: () => T): T {
  const previous = templateMode;
  templateMode = active;
  try {
    return fn();
  } finally {
    templateMode = previous;
  }
}

/** Blanks out a match while keeping string offsets. */
const blank = (match: string): string => ' '.repeat(match.length);

/**
 * Where the line opens a raw/comment region it does not close, and the pattern
 * that closes it. Code spans and closed regions on the line are skipped.
 */
function unclosedRegion(line: string): { index: number; close: RegExp } | null {
  const rest = line.replace(CODE_SPAN, blank).replace(RAW_ANY, blank).replace(COMMENT_ANY, blank);
  for (const [open, close] of REGION_OPENERS) {
    const index = [...rest.matchAll(open)].at(-1)?.index;
    if (index !== undefined) return { index, close };
  }
  return null;
}

/** GFM splits table cells on `|` before inline parsing; `\|` survives as a literal pipe. */
function escapeCellPipes(row: string): string {
  return row.replace(LINE_TAG, (tag) => tag.replace(/\|/g, '\\|'));
}

/**
 * Puts each standalone `{% %}` line in its own block (keeping list indentation),
 * or turns it into a table row when it sits inside a table. Fences and
 * multi-line raw/comment regions are copied untouched.
 */
export function preprocessTemplate(source: string): string {
  const out: string[] = [];
  let fence: string | null = null;
  let region: RegExp | null = null;

  for (const line of source.split('\n')) {
    if (fence) {
      out.push(line);
      const marker = FENCE.exec(line)?.[1];
      if (marker && marker[0] === fence[0] && marker.length >= fence.length && line.trim() === marker) fence = null;
      continue;
    }
    if (region) {
      out.push(line);
      if (region.test(line)) region = null;
      continue;
    }

    const marker = FENCE.exec(line)?.[1];
    if (marker) {
      fence = marker;
      out.push(line);
      continue;
    }

    const tag = STANDALONE_TAG.exec(line);
    const opened = unclosedRegion(line);
    // Rows chain off the last line written, so a blank line or block marker ends the table.
    const inTable = TABLE_ROW.test(out.at(-1) ?? '');
    if (tag && inTable) {
      out.push(escapeCellPipes(`${tag[1]}| ${tag[2]} |`));
    } else if (tag) {
      out.push('', `${tag[1]}${tag[2]}`, '');
    } else if (opened && line.slice(0, opened.index).trim()) {
      // A region opened mid-line goes on its own line, so the block tokenizer takes all of it.
      out.push(line.slice(0, opened.index).trimEnd(), '', line.slice(opened.index));
    } else {
      out.push(TABLE_ROW.test(line) ? escapeCellPipes(line) : line);
    }
    region = opened?.close ?? null;
  }
  return out.join('\n');
}

/** Template source without tags or comments, for word counts. Tags never span lines here. */
export function stripTemplateTags(source: string): string {
  return source.replace(COMMENT_ANY, ' ').replace(LINE_TAG, ' ');
}

const CODE_TAG = new RegExp(String.raw`\{\{-?${BODY}-?\}\}|\{%-?${BODY}-?%\}`, 'g');

function pill(open: string, body: string, close: string): string {
  return `<span class="tpl-tag">${label(open, body, close)}</span>`;
}

/**
 * Inline code with template tags as pills; a span holding one tag alone becomes
 * just the pill. Returns null outside template mode or when the span has no tags.
 */
export function renderTemplateCodespan(text: string): string | null {
  if (!templateMode) return null;
  let html = '';
  let last = 0;
  let tags = 0;
  for (const match of text.matchAll(CODE_TAG)) {
    html += escapeHtml(text.slice(last, match.index));
    html += match[1] !== undefined ? pill('{{', match[1], '}}') : pill('{%', match[2]!, '%}');
    last = match.index + match[0].length;
    tags++;
  }
  if (!tags) return null;
  if (tags === 1 && html.startsWith('<span') && last === text.length) return html;
  return `<code>${html}${escapeHtml(text.slice(last))}</code>`;
}

function label(open: string, body: string, close: string): string {
  const inner = body.trim();
  return escapeHtml(inner ? `${open} ${inner} ${close}` : `${open}${close}`);
}

function blockStart(src: string): number | undefined {
  return templateMode ? src.search(BLOCK_START) : undefined;
}

function inlineStart(src: string): number | undefined {
  return templateMode ? src.search(/\{[{%#]/) : undefined;
}

const templateCommentBlock = {
  name: 'templateCommentBlock',
  level: 'block' as const,
  start: blockStart,
  tokenizer(src: string) {
    if (!templateMode) return;
    const match = COMMENT_BLOCK.exec(src);
    if (match) return { type: 'templateCommentBlock', raw: match[0] };
  },
  renderer: () => '',
};

const templateRawBlock = {
  name: 'templateRawBlock',
  level: 'block' as const,
  start: blockStart,
  tokenizer(this: TokenizerThis, src: string) {
    if (!templateMode) return;
    const match = RAW_BLOCK.exec(src);
    if (!match) return;
    const options = this.lexer.options;
    const tokens = withTemplateMode(false, () => Lexer.lex(match[1], options));
    return { type: 'templateRawBlock', raw: match[0], tokens };
  },
  renderer(this: RendererThis, token: Record<string, unknown>) {
    return withTemplateMode(false, () => this.parser.parse(token.tokens as Token[]));
  },
};

const templateBlock = {
  name: 'templateBlock',
  level: 'block' as const,
  start: blockStart,
  tokenizer(src: string) {
    if (!templateMode) return;
    const match = BLOCK_TAG.exec(src);
    if (match) return { type: 'templateBlock', raw: match[0], text: match[1] };
  },
  renderer(token: Record<string, unknown>) {
    return `<div class="tpl-block"><span class="tpl-block__label">${label('{%', token.text as string, '%}')}</span></div>\n`;
  },
};

const templateCommentInline = {
  name: 'templateCommentInline',
  level: 'inline' as const,
  start: inlineStart,
  tokenizer(src: string) {
    if (!templateMode) return;
    const match = COMMENT_INLINE.exec(src);
    if (match) return { type: 'templateCommentInline', raw: match[0] };
  },
  renderer: () => '',
};

const templateRawInline = {
  name: 'templateRawInline',
  level: 'inline' as const,
  start: inlineStart,
  tokenizer(this: TokenizerThis, src: string) {
    if (!templateMode) return;
    const match = RAW_INLINE.exec(src);
    if (!match) return;
    const tokens = withTemplateMode(false, () => this.lexer.inlineTokens(match[1]));
    return { type: 'templateRawInline', raw: match[0], tokens };
  },
  renderer(this: RendererThis, token: Record<string, unknown>) {
    return withTemplateMode(false, () => this.parser.parseInline(token.tokens as Token[]));
  },
};

const templateTag = {
  name: 'templateTag',
  level: 'inline' as const,
  start: inlineStart,
  tokenizer(src: string) {
    if (!templateMode) return;
    const output = OUTPUT_TAG.exec(src);
    if (output) return { type: 'templateTag', raw: output[0], text: output[1], open: '{{', close: '}}' };
    const statement = STATEMENT_TAG.exec(src);
    if (statement) return { type: 'templateTag', raw: statement[0], text: statement[1], open: '{%', close: '%}' };
  },
  renderer(token: Record<string, unknown>) {
    return pill(token.open as string, token.text as string, token.close as string);
  },
};

/**
 * marked tries the most recently registered tokenizer first, so plain tags go
 * first here and comments last: comments win over raw, raw over plain tags.
 */
export const templateExtensions = {
  block: [templateBlock, templateRawBlock, templateCommentBlock],
  inline: [templateTag, templateRawInline, templateCommentInline],
};
