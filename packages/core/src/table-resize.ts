const TABLE_SELECTOR = '.markdown-table-wrap > table';
const HANDLE_CLASS = 'markdown-table__resize-handle';
const HIGHLIGHT_CLASS = 'markdown-table__resize-highlight';
const MIN_COLUMN_WIDTH = 80;
const KEYBOARD_STEP = 8;
const KEYBOARD_FAST_STEP = 32;

interface TableSnapshot {
  baseWidths: number[];
  currentWidths: number[];
  hasExplicitWidths: boolean;
}

const liveStates = new WeakMap<HTMLTableElement, TableSnapshot>();
const activeHighlights = new WeakMap<Document, { table: HTMLTableElement; clear: () => void }>();

function getHeaderCells(table: HTMLTableElement): HTMLTableCellElement[] {
  const row = table.querySelector('thead > tr:first-child');
  if (!row) return [];

  return Array.from(row.children).filter(
    (cell): cell is HTMLTableCellElement => cell instanceof HTMLTableCellElement && cell.tagName === 'TH',
  );
}

function getMeasuredWidth(cell: HTMLTableCellElement): number {
  const measured = [cell.getBoundingClientRect().width, cell.scrollWidth, cell.clientWidth].find((width) => width > 0);
  return measured ?? MIN_COLUMN_WIDTH;
}

function getState(headerCells: HTMLTableCellElement[], snapshot?: TableSnapshot): TableSnapshot {
  if (snapshot?.currentWidths.length === headerCells.length) return snapshot;

  const baseWidths = headerCells.map(getMeasuredWidth);
  return { baseWidths, currentWidths: [...baseWidths], hasExplicitWidths: false };
}

function measureAutomaticWidths(table: HTMLTableElement, state: TableSnapshot): void {
  if (state.hasExplicitWidths) return;
  state.baseWidths = getHeaderCells(table).map(getMeasuredWidth);
  state.currentWidths = [...state.baseWidths];
}

function totalWidth(widths: number[]): number {
  return widths.reduce((total, width) => total + width, 0);
}

function setHandleValue(handle: HTMLElement, width: number, tableWidth: number): void {
  handle.setAttribute('aria-valuenow', String(width / tableWidth * 100));
  handle.setAttribute('aria-valuetext', `${Math.round(width)} pixels`);
}

function applyWidths(table: HTMLTableElement, state: TableSnapshot): void {
  const columns = Array.from(table.querySelectorAll<HTMLTableColElement>('colgroup[data-table-resize] > col'));

  columns.forEach((column, index) => {
    column.style.width = state.hasExplicitWidths ? `${state.currentWidths[index]}px` : '';
  });
  table.toggleAttribute('data-table-resized', state.hasExplicitWidths);
  table.style.width = state.hasExplicitWidths ? `${totalWidth(state.currentWidths)}px` : '';
  measureAutomaticWidths(table, state);

  const tableWidth = totalWidth(state.currentWidths);
  getHeaderCells(table).forEach((cell, index) => {
    const handle = cell.querySelector<HTMLElement>(`:scope > .${HANDLE_CLASS}`);
    if (handle) setHandleValue(handle, state.currentWidths[index], tableWidth);
  });
}

function resetColumn(table: HTMLTableElement, state: TableSnapshot, index: number): void {
  if (!state.hasExplicitWidths) return;
  state.currentWidths[index] = state.baseWidths[index];
  state.hasExplicitWidths = state.currentWidths.some((width, column) => width !== state.baseWidths[column]);
  applyWidths(table, state);
}

function highlightColumn(table: HTMLTableElement, index: number): void {
  const document = table.ownerDocument;
  activeHighlights.get(document)?.clear();

  const cells = Array.from(table.rows, (row) => row.cells.item(index));
  cells.forEach((cell) => cell?.classList.add(HIGHLIGHT_CLASS));

  const clear = (): void => {
    cells.forEach((cell) => cell?.classList.remove(HIGHLIGHT_CLASS));
    document.removeEventListener('pointerdown', armClick, true);
    document.removeEventListener('click', clear, true);
    activeHighlights.delete(document);
  };
  // Wait for a new pointer sequence so the click emitted at the end of a drag keeps the highlight.
  const armClick = (): void => document.addEventListener('click', clear, { capture: true, once: true });

  activeHighlights.set(document, { table, clear });
  document.addEventListener('pointerdown', armClick, { capture: true, once: true });
}

function resizeColumn(table: HTMLTableElement, state: TableSnapshot, index: number, width: number): boolean {
  const currentWidth = state.currentWidths[index];
  if (width <= currentWidth && currentWidth <= MIN_COLUMN_WIDTH) return false;
  const nextWidth = Math.max(MIN_COLUMN_WIDTH, width);
  if (nextWidth === currentWidth) return false;

  state.currentWidths[index] = nextWidth;
  state.hasExplicitWidths = true;
  applyWidths(table, state);
  return true;
}

function attachHandle(table: HTMLTableElement, state: TableSnapshot, cell: HTMLTableCellElement, index: number): void {
  cell.dataset.tableResizeCell = 'true';
  const handle = table.ownerDocument.createElement('button');
  handle.type = 'button';
  handle.className = HANDLE_CLASS;
  handle.tabIndex = 0;
  handle.setAttribute('role', 'separator');
  handle.setAttribute('aria-orientation', 'vertical');
  handle.setAttribute('aria-label', `Resize ${cell.textContent?.trim() || `Column ${index + 1}`} column`);
  setHandleValue(handle, state.currentWidths[index], totalWidth(state.currentWidths));
  handle.addEventListener('focus', () => {
    if (state.hasExplicitWidths) return;
    measureAutomaticWidths(table, state);
    setHandleValue(handle, state.currentWidths[index], totalWidth(state.currentWidths));
  });

  let drag: { pointerId: number; startX: number; startWidth: number; didResize: boolean } | undefined;
  handle.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !event.isPrimary || drag) return;

    measureAutomaticWidths(table, state);
    drag = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startWidth: state.currentWidths[index],
      didResize: false,
    };
    handle.setPointerCapture?.(event.pointerId);
    event.preventDefault();
  });

  handle.addEventListener('pointermove', (event) => {
    if (!drag || drag.pointerId !== event.pointerId) return;
    const delta = event.clientX - drag.startX;
    if (resizeColumn(table, state, index, drag.startWidth + delta) && !drag.didResize) {
      highlightColumn(table, index);
      drag.didResize = true;
    }
  });

  const stop = (event: PointerEvent): void => {
    if (drag?.pointerId === event.pointerId) drag = undefined;
  };
  handle.addEventListener('pointerup', stop);
  handle.addEventListener('pointercancel', stop);
  handle.addEventListener('lostpointercapture', stop);

  handle.addEventListener('keydown', (event) => {
    const keyboard = event as KeyboardEvent;
    if (keyboard.key !== 'ArrowLeft' && keyboard.key !== 'ArrowRight') return;

    const step = keyboard.shiftKey ? KEYBOARD_FAST_STEP : KEYBOARD_STEP;
    const direction = keyboard.key === 'ArrowRight' ? 1 : -1;
    measureAutomaticWidths(table, state);
    if (resizeColumn(table, state, index, state.currentWidths[index] + direction * step)) {
      highlightColumn(table, index);
    }
    keyboard.preventDefault();
  });

  handle.addEventListener('dblclick', () => resetColumn(table, state, index));
  cell.append(handle);
}

function enhanceTable(table: HTMLTableElement, snapshot: TableSnapshot | undefined): void {
  if (liveStates.has(table)) return;
  const headerCells = getHeaderCells(table);
  if (headerCells.length < 2) return;

  const state = getState(headerCells, snapshot);
  const colgroup = table.ownerDocument.createElement('colgroup');
  colgroup.dataset.tableResize = 'true';

  headerCells.forEach(() => colgroup.append(table.ownerDocument.createElement('col')));
  table.prepend(colgroup);
  table.dataset.tableResizable = 'true';
  liveStates.set(table, state);

  headerCells.forEach((cell, index) => attachHandle(table, state, cell, index));
  if (state.hasExplicitWidths) applyWidths(table, state);
}

function groupTablesByHeader(container: Element): Map<string, HTMLTableElement[]> {
  const groups = new Map<string, HTMLTableElement[]>();
  for (const table of container.querySelectorAll<HTMLTableElement>(TABLE_SELECTOR)) {
    const labels = getHeaderCells(table).map((cell) => {
      if (!cell.querySelector('.math-inline')) return cell.textContent?.trim();
      const label = cell.cloneNode(true) as HTMLElement;
      // Use the same key before and after the inline math renderer loads.
      label.querySelectorAll('.math-inline').forEach((math) => math.replaceWith('$'));
      return label.textContent?.trim();
    });
    const key = JSON.stringify(labels);
    const group = groups.get(key);
    if (group) group.push(table);
    else groups.set(key, [table]);
  }
  return groups;
}

export function captureTableResizeState(container: Element): Map<string, TableSnapshot> {
  const highlight = activeHighlights.get(container.ownerDocument);
  if (highlight && (!highlight.table.isConnected || container.contains(highlight.table))) highlight.clear();

  const snapshots = new Map<string, TableSnapshot>();
  for (const [key, tables] of groupTablesByHeader(container)) {
    if (tables.length !== 1) continue;
    const state = liveStates.get(tables[0]);
    if (state?.hasExplicitWidths) snapshots.set(key, state);
  }
  return snapshots;
}

export function enhanceTableResize(container: Element, snapshots: Map<string, TableSnapshot>): void {
  for (const [key, tables] of groupTablesByHeader(container)) {
    const snapshot = tables.length === 1 ? snapshots.get(key) : undefined;
    tables.forEach((table) => enhanceTable(table, snapshot));
  }
}
