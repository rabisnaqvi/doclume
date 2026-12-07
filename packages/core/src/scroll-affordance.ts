const SCROLLER_SELECTOR = '.markdown-table-wrap, .code-block__scroll, .math-block, .mermaid';
const EDGE_TOLERANCE_PX = 1;

const tracked = new WeakSet<Element>();

function update(el: HTMLElement): void {
  const max = el.scrollWidth - el.clientWidth;
  const left = Math.abs(el.scrollLeft);
  const overflowing = max > EDGE_TOLERANCE_PX;
  el.toggleAttribute('data-scroll-left', overflowing && left > EDGE_TOLERANCE_PX);
  el.toggleAttribute('data-scroll-right', overflowing && left < max - EDGE_TOLERANCE_PX);
}

/**
 * Marks horizontal scrollers with `data-scroll-left` / `data-scroll-right` while
 * content is hidden on that side; CSS draws the edge fade from those flags.
 * Safe to call repeatedly: new scrollers get listeners, known ones just refresh.
 */
export function trackScrollers(root: ParentNode | null | undefined): void {
  if (!root) return;

  const resizeObserver =
    typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => {
      for (const { target } of entries) {
        const scroller = tracked.has(target) ? target : target.parentElement;
        if (scroller instanceof HTMLElement && tracked.has(scroller)) update(scroller);
      }
    }) : undefined;

  root.querySelectorAll<HTMLElement>(SCROLLER_SELECTOR).forEach((el) => {
    if (!tracked.has(el)) {
      tracked.add(el);
      el.addEventListener('scroll', () => update(el), { passive: true });
      // The scroller's own box doesn't change when its content grows, so watch both.
      resizeObserver?.observe(el);
      if (el.firstElementChild) resizeObserver?.observe(el.firstElementChild);
    }
    update(el);
  });
}
