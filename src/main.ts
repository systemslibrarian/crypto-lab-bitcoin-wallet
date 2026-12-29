import './style.css';
import './extra.css';
import { mountApp } from './ui';
import { EXHIBITS, exhibitStripMarkup, trackExhibitStrip } from './strip';
import {
  deriveAddress,
  mnemonicToSeed,
  bytesToHex,
  hexToBytes,
  derivePath,
  serializeXprv,
  serializeXpub,
} from './engine';

const THEME_KEY = 'crypto-lab-theme';

function applyTheme(theme: 'dark' | 'light'): void {
  document.documentElement.setAttribute('data-theme', theme);
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* storage may be disabled — ignore */
  }
  const toggle = document.getElementById('theme-toggle');
  if (toggle) {
    toggle.textContent = theme === 'dark' ? '🌙' : '☀️';
    toggle.setAttribute(
      'aria-label',
      theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
    );
  }
}

function currentTheme(): 'dark' | 'light' {
  const attr = document.documentElement.getAttribute('data-theme');
  return attr === 'light' ? 'light' : 'dark';
}

function wireThemeToggle(): void {
  applyTheme(currentTheme());
  const toggle = document.getElementById('theme-toggle');
  if (!toggle) return;
  toggle.addEventListener('click', () => {
    applyTheme(currentTheme() === 'dark' ? 'light' : 'dark');
  });
}

function selfTest(): void {
  // eslint-disable-next-line no-console
  console.group('crypto-lab-bitcoin-wallet · self-test');
  try {
    // BIP-32 / address sanity: privkey = 1 → P2PKH 1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH.
    const one = new Uint8Array(32);
    one[31] = 1;
    const bundle = deriveAddress(one);
    const expected = '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH';
    console.log('privkey=1 P2PKH ===', bundle.p2pkh, '— expect', expected);
    if (bundle.p2pkh !== expected) {
      console.error('SELF-TEST FAIL: P2PKH mismatch for privkey=1');
    }

    // BIP-39 test vector: 12x "abandon" + "about" + passphrase "TREZOR"
    // -> seed begins with c55257c360c07c72.
    const m =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const seedHex = bytesToHex(mnemonicToSeed(m, 'TREZOR'));
    console.log('BIP-39 seed prefix ===', seedHex.slice(0, 16), '— expect c55257c360c07c72');
    if (!seedHex.startsWith('c55257c360c07c72')) {
      console.error('SELF-TEST FAIL: BIP-39 PBKDF2 seed mismatch');
    }

    // BIP-32 Test Vector 1: seed 000102...0f, derive the mixed hardened/normal
    // path m/0'/1/2'/2/1000000000 and compare the serialized xprv/xpub to the
    // official extended keys. This exercises the full HD derivation chain, not
    // just the master key.
    const tvSeed = hexToBytes('000102030405060708090a0b0c0d0e0f');
    const tvKey = derivePath(tvSeed, "m/0'/1/2'/2/1000000000");
    const expXprv =
      'xprvA41z7zogVVwxVSgdKUHDy1SKmdb533PjDz7J6N6mV6uS3ze1ai8FHa8kmHScGpWmj4WggLyQjgPie1rFSruoUihUZREPSL39UNdE3BBDu76';
    const expXpub =
      'xpub6H1LXWLaKsWFhvm6RVpEL9P4KfRZSW7abD2ttkWP3SSQvnyA8FSVqNTEcYFgJS2UaFcxupHiYkro49S8yGasTvXEYBVPamhGW6cFJodrTHy';
    const gotXprv = serializeXprv(tvKey);
    const gotXpub = serializeXpub(tvKey);
    console.log("BIP-32 Vector 1  m/0'/1/2'/2/1000000000 xprv ===", gotXprv === expXprv ? 'match' : gotXprv);
    if (gotXprv !== expXprv || gotXpub !== expXpub) {
      console.error('SELF-TEST FAIL: BIP-32 Test Vector 1 derivation mismatch');
    }
  } catch (err) {
    console.error('Self-test threw:', err);
  } finally {
    console.groupEnd();
  }
}

function installLearningAdditions(root: HTMLDivElement): void {
  const hero = root.querySelector<HTMLElement>('.hero-panel');
  const main = root.querySelector<HTMLElement>('#main-content');
  if (!hero || !main) throw new Error('Hero or main content was not mounted.');

  const callout = document.createElement('aside');
  callout.className = 'challenge-callout';
  callout.innerHTML = '<a href="#challenge">🎯 Challenge — write your own attack in Python and measure it →</a>';
  hero.insertAdjacentElement('afterend', callout);

  const strip = document.createElement('nav');
  strip.className = 'exhibit-strip';
  strip.setAttribute('aria-label', 'Exhibits');
  strip.innerHTML = exhibitStripMarkup();
  callout.insertAdjacentElement('afterend', strip);

  const challenge = document.createElement('section');
  challenge.id = 'challenge';
  challenge.className = 'lab-section challenge-shell';
  challenge.setAttribute('aria-label', 'Challenge');
  challenge.innerHTML = '<p class="challenge-loading">Open this section to load the Python Challenge.</p>';
  main.append(challenge);

  let mounting: Promise<void> | undefined;
  const mountChallenge = (): Promise<void> => {
    if (mounting) return mounting;
    mounting = import('./student-challenge').then(({ mountBitcoinWalletChallenge }) => {
      challenge.replaceChildren();
      mountBitcoinWalletChallenge(challenge);
    });
    return mounting;
  };

  const route = (): void => {
    if (location.hash === '#student-adversary' || location.hash === '#attack-challenge') {
      history.replaceState(null, '', '#challenge');
    }
    if (location.hash === '#challenge' || location.hash.startsWith('#share=')) {
      void mountChallenge().then(() => {
        if (location.hash === '#challenge') challenge.scrollIntoView({ block: 'start' });
      });
    }
  };
  window.addEventListener('hashchange', route);
  callout.addEventListener('click', () => void mountChallenge());
  strip
    .querySelector('.exhibit-strip-item[href="#challenge"]')
    ?.addEventListener('click', () => void mountChallenge());
  route();
  // The exhibits are drawn after the page loads, so a shared link to one of them cannot land on it
  // by itself. route() does the same for the Challenge once its panel is mounted.
  const linked = EXHIBITS.find(({ id }) => id !== 'challenge' && location.hash === `#${id}`);
  if (linked) document.getElementById(linked.id)?.scrollIntoView({ block: 'start' });

  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.isIntersecting)) {
      observer.disconnect();
      void mountChallenge();
    }
  }, { rootMargin: '300px 0px' });
  // An observer reports only changes, so a reader who jumps past the Challenge (find in page, or a reload
  // that keeps the place) never brings it near the screen. Watching what follows it loads the panel for them too.
  for (const block of [challenge, ...document.querySelectorAll('#further-reading, .related-demos, .scripture-footer')]) observer.observe(block);
}

function boot(): void {
  const root = document.getElementById('app');
  if (!(root instanceof HTMLDivElement)) {
    throw new Error('#app root not found');
  }
  mountApp(root);
  installLearningAdditions(root);
  trackExhibitStrip();
  wireThemeToggle();
  selfTest();
  document.documentElement.dataset.appReady = 'true';
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot, { once: true });
} else {
  boot();
}
