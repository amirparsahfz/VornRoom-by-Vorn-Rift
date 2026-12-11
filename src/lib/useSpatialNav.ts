import type { KeyboardEvent, RefObject } from 'react';

/**
 * Keyboard & Smart TV D-Pad spatial navigation helper.
 * Enables arrow-key stepping across focusable `[data-nav-item]` elements
 * inside a container while respecting RTL directionality.
 */
export function handleLinearNavKeyDown(
  e: KeyboardEvent<HTMLElement>,
  containerRef: RefObject<HTMLElement | null>,
  options: { orientation?: 'vertical' | 'horizontal' | 'both'; rtl?: boolean } = {},
): void {
  const { orientation = 'vertical', rtl = false } = options;
  const container = containerRef.current;
  if (!container) return;

  const isNext =
    (orientation !== 'horizontal' && e.key === 'ArrowDown') ||
    (orientation !== 'vertical' && e.key === (rtl ? 'ArrowLeft' : 'ArrowRight'));
  const isPrev =
    (orientation !== 'horizontal' && e.key === 'ArrowUp') ||
    (orientation !== 'vertical' && e.key === (rtl ? 'ArrowRight' : 'ArrowLeft'));

  const isHome = e.key === 'Home';
  const isEnd = e.key === 'End';

  if (!isNext && !isPrev && !isHome && !isEnd) return;

  const items = Array.from(
    container.querySelectorAll<HTMLElement>('[data-nav-item]:not([disabled])'),
  ).filter((el) => el.offsetParent !== null);

  if (items.length === 0) return;

  const active = document.activeElement as HTMLElement | null;
  const idx = active ? items.indexOf(active) : -1;

  let nextIdx = 0;
  if (isHome) {
    nextIdx = 0;
  } else if (isEnd) {
    nextIdx = items.length - 1;
  } else if (isNext) {
    nextIdx = idx >= 0 ? (idx + 1) % items.length : 0;
  } else if (isPrev) {
    nextIdx = idx >= 0 ? (idx - 1 + items.length) % items.length : items.length - 1;
  }

  e.preventDefault();
  const target = items[nextIdx];
  target.focus();
  target.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}
