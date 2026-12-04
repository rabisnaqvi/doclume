import React, { useEffect, useRef } from 'react';
import { FIND_TOGGLES, findToggleForKey, type FindApi } from '@doclume/core/react';

interface FindBarProps {
  find: FindApi;
  onClose: () => void;
  /** Bump to re-focus and select the input (Cmd/Ctrl+F while the bar is already open). */
  focusNonce: number;
}

export function FindBar({ find, onClose, focusNonce }: FindBarProps) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusNonce]);

  return (
    <div className={`vsc-find${find.error ? ' vsc-find--error' : ''}`} role="search" aria-label="Find in preview">
      <input
        ref={inputRef}
        className="vsc-find__input"
        type="text"
        placeholder="Find"
        aria-label="Find in preview"
        aria-invalid={find.error ? true : undefined}
        spellCheck={false}
        autoComplete="off"
        value={find.query}
        onChange={(e) => find.setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            if (e.shiftKey) find.prev();
            else find.next();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          } else {
            const option = findToggleForKey(e.nativeEvent);
            if (option) {
              e.preventDefault();
              find.toggle(option);
            }
          }
        }}
      />
      <span className="vsc-find__toggles" role="group" aria-label="Search options">
        {FIND_TOGGLES.map((t) => (
          <button
            key={t.key}
            type="button"
            className="vsc-find__btn vsc-find__toggle"
            aria-pressed={find.options[t.key]}
            aria-label={t.title}
            title={t.title}
            onClick={() => {
              find.toggle(t.key);
              inputRef.current?.focus();
            }}
          >
            {t.label}
          </button>
        ))}
      </span>
      <span className="vsc-find__status" role="status" aria-live="polite">{find.status}</span>
      <button type="button" className="vsc-find__btn" onClick={find.prev} disabled={!find.count} aria-label="Previous Match (Shift+Enter)" title="Previous Match (Shift+Enter)">↑</button>
      <button type="button" className="vsc-find__btn" onClick={find.next} disabled={!find.count} aria-label="Next Match (Enter)" title="Next Match (Enter)">↓</button>
      <button type="button" className="vsc-find__btn" onClick={onClose} aria-label="Close (Escape)" title="Close (Escape)">✕</button>
    </div>
  );
}
