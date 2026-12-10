import type { DocumentKind } from './types.js';

/** Files rendered as plain markdown. */
const MARKDOWN_EXTENSIONS = [
  '.md',
  '.markdown',
  '.mdown',
  '.mkdn',
  '.prompt',
  '.instructions',
  '.chatagent',
  '.skill',
] as const;

/** Jinja-family templates (Nunjucks, Jinja, Liquid) with a markdown body. */
const TEMPLATE_EXTENSIONS = ['.njk', '.nunjucks', '.j2', '.jinja', '.jinja2', '.liquid'] as const;

export const SUPPORTED_EXTENSIONS = [...MARKDOWN_EXTENSIONS, ...TEMPLATE_EXTENSIONS] as const;

function extensionOf(filename: string): string {
  const base = filename.split(/[\\/]/).pop() ?? '';
  const dot = base.lastIndexOf('.');
  return dot > 0 ? base.slice(dot).toLowerCase() : '';
}

/** Kind of document, decided by the final extension (`post.md.njk` is a template). */
export function detectDocumentKind(filename: string): DocumentKind {
  const ext = extensionOf(filename);
  return (TEMPLATE_EXTENSIONS as readonly string[]).includes(ext) ? 'template' : 'markdown';
}

export function isSupportedFilename(filename: string): boolean {
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(extensionOf(filename));
}
