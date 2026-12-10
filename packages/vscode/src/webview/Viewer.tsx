import React, { useState, useEffect, useLayoutEffect, useReducer, useRef, useCallback } from 'react';
import {
  THEMES,
  renderDocument,
  type DocumentKind,
  type ThemeId,
  type WebviewMessage,
  type HostMessage,
} from '@doclume/core';
import { useFind } from '@doclume/core/react';
import { FindBar } from './FindBar.js';
import '@doclume/core/css/themes.css';
import '@doclume/core/css/markdown.css';
import './fonts.css';

const vscode = typeof acquireVsCodeApi !== 'undefined' ? acquireVsCodeApi() : null;

declare function acquireVsCodeApi(): { postMessage(msg: unknown): void };

declare global {
  interface Window {
    __DOCLUME_INIT__?: { markdown: string; kind?: DocumentKind; theme: ThemeId };
  }
}

function readInit() {
  return typeof window !== 'undefined' ? window.__DOCLUME_INIT__ : undefined;
}

export function Viewer() {
  const init = readInit();

  const [markdown, setMarkdown] = useState(init?.markdown ?? '');
  const [kind, setKind] = useState<DocumentKind>(init?.kind ?? 'markdown');
  const [theme, setTheme] = useState<ThemeId>(init?.theme ?? 'manual');
  const contentRef = useRef<HTMLElement>(null);
  const [renderVersion, bumpRenderVersion] = useReducer((v: number) => v + 1, 0);
  const [findOpen, setFindOpen] = useState(false);
  const [focusNonce, bumpFocusNonce] = useReducer((v: number) => v + 1, 0);

  // Highlights and hit counting only run while the bar is open; the query survives closing.
  const find = useFind({
    rootRef: contentRef,
    contentKey: renderVersion,
    enabled: findOpen,
    topInset: 64,
    bottomInset: 40,
  });
  const { setQuery } = find;
  // `find` is a new object each render; the keydown listener reads it through a ref instead of re-subscribing.
  const findRef = useRef(find);
  findRef.current = find;

  const openFind = useCallback(() => {
    const selected = window.getSelection()?.toString().trim() ?? '';
    // Like VS Code's own find widget: seed from a short, single-line selection.
    if (selected && selected.length <= 200 && !/\n/.test(selected)) setQuery(selected);
    setFindOpen(true);
    bumpFocusNonce();
  }, [setQuery]);

  const openFindRef = useRef(openFind);
  openFindRef.current = openFind;

  const closeFind = useCallback(() => {
    setFindOpen(false);
    (document.activeElement as HTMLElement | null)?.blur();
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const find = findRef.current;
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'f') {
        e.preventDefault();
        openFind();
      } else if (e.key === 'F3' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        // F3 / Shift+F3 reuse the last query, reopening the bar if needed.
        e.preventDefault();
        if (!find.query.trim()) { openFind(); return; }
        const dir = e.shiftKey ? 'prev' : 'next';
        if (findOpen && find.settled) {
          if (dir === 'prev') find.prev(); else find.next();
        } else {
          find.stepWhenSettled(dir);
          setFindOpen(true);
        }
      } else if (e.key === 'Escape' && findOpen) {
        closeFind();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [findOpen, openFind, closeFind]);

  useEffect(() => {
    // Apply initial theme to <html> (extension also sets data-theme on the element,
    // but doing it here avoids a flash if init data is present).
    if (init?.theme) document.documentElement.dataset.theme = init.theme;

    const handler = (event: MessageEvent<WebviewMessage>) => {
      const msg = event.data;
      if (msg.type === 'update') {
        setMarkdown(msg.markdown);
        setKind(msg.kind ?? 'markdown');
      } else if (msg.type === 'theme') {
        document.documentElement.dataset.theme = msg.id;
        setTheme(msg.id);
      } else if (msg.type === 'find') {
        openFindRef.current();
      }
    };

    window.addEventListener('message', handler);

    const ready: HostMessage = { type: 'ready' };
    vscode?.postMessage(ready);

    return () => window.removeEventListener('message', handler);
  }, []);

  useLayoutEffect(() => {
    if (!contentRef.current || !markdown) return;
    const themeObj = THEMES.find((t) => t.id === theme) ?? THEMES[0]!;
    const ac = new AbortController();
    const container = contentRef.current;

    void renderDocument(container, markdown, themeObj, ac.signal, { kind }).catch((err) => {
      if (ac.signal.aborted) return;
      console.error('Doclume: renderDocument failed', err);
      container.innerHTML = '<p><strong>Render failed.</strong> Open Developer Tools console for details.</p>';
    }).finally(() => {
      if (!ac.signal.aborted) bumpRenderVersion();
    });

    return () => ac.abort();
  }, [markdown, kind, theme]);

  if (!markdown) {
    return (
      <div className="vsc-empty">
        <p>Open a <code>.md</code>, <code>.prompt</code>, <code>.instructions</code>, <code>.chatagent</code>, <code>.skill</code>, or Nunjucks / Jinja / Liquid template (<code>.njk</code>, <code>.j2</code>, <code>.liquid</code>, …) file and click <strong>Open in Doclume</strong> to preview it here.</p>
      </div>
    );
  }

  return (
    <div className="vsc-viewer">
      {findOpen && <FindBar find={find} onClose={closeFind} focusNonce={focusNonce} />}
      <article
        ref={contentRef}
        className="markdown"
      />
    </div>
  );
}
