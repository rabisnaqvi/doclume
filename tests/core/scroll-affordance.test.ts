import { trackScrollers } from '../../packages/core/src/scroll-affordance.js';

function makeScroller(scrollWidth: number, clientWidth: number): HTMLElement {
  document.body.innerHTML = '<div class="markdown-table-wrap"><table></table></div>';
  const el = document.querySelector<HTMLElement>('.markdown-table-wrap')!;
  Object.defineProperty(el, 'scrollWidth', { configurable: true, value: scrollWidth });
  Object.defineProperty(el, 'clientWidth', { configurable: true, value: clientWidth });
  return el;
}

describe('trackScrollers', () => {
  it('flags nothing when content fits', () => {
    const el = makeScroller(300, 300);
    trackScrollers(document.body);

    expect(el.hasAttribute('data-scroll-left')).toBe(false);
    expect(el.hasAttribute('data-scroll-right')).toBe(false);
  });

  it('flags only the right edge at scroll start', () => {
    const el = makeScroller(900, 300);
    trackScrollers(document.body);

    expect(el.hasAttribute('data-scroll-left')).toBe(false);
    expect(el.hasAttribute('data-scroll-right')).toBe(true);
  });

  it('flags both edges mid-scroll and only the left edge at the end', () => {
    const el = makeScroller(900, 300);
    trackScrollers(document.body);

    el.scrollLeft = 200;
    el.dispatchEvent(new Event('scroll'));
    expect(el.hasAttribute('data-scroll-left')).toBe(true);
    expect(el.hasAttribute('data-scroll-right')).toBe(true);

    el.scrollLeft = 600;
    el.dispatchEvent(new Event('scroll'));
    expect(el.hasAttribute('data-scroll-left')).toBe(true);
    expect(el.hasAttribute('data-scroll-right')).toBe(false);
  });

  it('is safe to call repeatedly and refreshes known scrollers', () => {
    const el = makeScroller(300, 300);
    trackScrollers(document.body);
    Object.defineProperty(el, 'scrollWidth', { configurable: true, value: 900 });
    trackScrollers(document.body);

    expect(el.hasAttribute('data-scroll-right')).toBe(true);
  });
});
