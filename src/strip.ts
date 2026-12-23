// strip.ts — the exhibit strip: a numbered jump menu to every exhibit, under the Challenge callout.

/** The exhibits in page order. Each title is the heading that the exhibit has on the page. */
export const EXHIBITS: ReadonlyArray<{ readonly id: string; readonly title: string }> = [
  { id: 'key-address', title: 'Key → Address' },
  { id: 'byte-flow', title: 'Watch the bytes flow' },
  { id: 'seed-wallet', title: 'Seed phrase → HD wallet' },
  { id: 'path-breakdown', title: 'BIP-44 path breakdown' },
  { id: 'bits-to-words', title: 'Bits → words: the BIP-39 encoder' },
  { id: 'concepts', title: 'Understand it' },
  { id: 'safety', title: 'Stay safe' },
  { id: 'challenge', title: 'Challenge' },
];

export function exhibitStripMarkup(): string {
  const items = EXHIBITS.map(
    ({ id, title }, index) =>
      `<li><a class="exhibit-strip-item" href="#${id}"><span class="exhibit-strip-num" aria-hidden="true">${String(index + 1).padStart(2, '0')}</span> ${title}</a></li>`,
  ).join('');
  return `<ol role="list">${items}</ol>`;
}

/**
 * Underline the exhibit being read: the last one whose top has reached the place where a jump to
 * it lands (its scroll-margin-top, under the sticky top bar).
 */
export function trackExhibitStrip(): void {
  const links = Array.from(document.querySelectorAll<HTMLAnchorElement>('.exhibit-strip-item'));
  const targets = links.map((link) => document.getElementById(link.hash.slice(1)));
  let frame = 0;
  const update = (): void => {
    frame = 0;
    let current = -1;
    targets.forEach((target, index) => {
      if (!target) return;
      const line = parseFloat(getComputedStyle(target).scrollMarginTop) + 8;
      if (target.getBoundingClientRect().top <= line) current = index;
    });
    links.forEach((link, index) => {
      if (index === current) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
    });
  };
  const schedule = (): void => {
    if (!frame) frame = requestAnimationFrame(update);
  };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', schedule, { passive: true });
  update();
}
