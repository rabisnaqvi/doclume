// packages/core/src/index.ts

export { renderDocument } from './renderer.js';

export { bootstrapRoot } from './bootstrap.js';
export { THEMES } from './themes.js';
export { detectDocumentKind, isSupportedFilename, SUPPORTED_EXTENSIONS } from './document-kind.js';
export type {
  ThemeId,
  Theme,
  TocEntry,
  DocumentKind,
  RenderOptions,
  DocState,
  DocumentRenderResult,
  Prefs,
  WebviewMessage,
  HostMessage,
} from './types.js';
