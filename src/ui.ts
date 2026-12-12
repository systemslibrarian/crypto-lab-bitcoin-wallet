// ui.ts — renders the Bitcoin wallet-mechanics demo. All crypto is delegated to engine.ts.
import {
  deriveAddress,
  randomPrivateKey,
  hexToBytes,
  bytesToHex,
  entropyToMnemonic,
  validateMnemonic,
  mnemonicToSeed,
  masterKeyFromSeed,
  derivePath,
  serializeXprv,
  serializeXpub,
  type AddressBundle,
  type HDKey,
} from './engine';
import { WORDLIST } from './wordlist';
import {
  PIPELINE_STEPS,
  SEED_STEPS,
  CONCEPTS,
  SAFETY,
  PATH_STEPS,
  PURPOSE_PATHS,
  DEFAULT_DERIVATION_PATH,
  SCRIPTURE_TEXT,
  SCRIPTURE_CITATION,
  NO_UNDETECTED_CHANGE_NOTE,
} from './data';
import { encodeQR, renderQRSVG } from './qr';
import { byteFlowDiagram, bip39Strip, type ByteFlow, type Bip39Strip } from './flow';

// =====================================================================
// Tiny DOM helper
// =====================================================================
type Attrs = Record<string, string | boolean | number | undefined> & {
  text?: string;
  html?: string;
  on?: Record<string, EventListener>;
};
function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  children: (Node | string)[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  const { text, html, on, ...rest } = attrs;
  for (const [k, v] of Object.entries(rest)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') node.className = String(v);
    else if (
      k.startsWith('data-') ||
      k.startsWith('aria-') ||
      k === 'role' ||
      k === 'tabindex'
    ) {
      node.setAttribute(k, String(v));
    } else if (k === 'id') node.id = String(v);
    else if (k === 'for') node.setAttribute('for', String(v));
    else node.setAttribute(k, String(v));
  }
  if (text !== undefined) node.textContent = text;
  if (html !== undefined) node.innerHTML = html;
  if (on) for (const [ev, fn] of Object.entries(on)) node.addEventListener(ev, fn);
  for (const c of children) node.append(c);
  return node;
}

// =====================================================================
// Inline glossary — first mention of a spike term becomes a <dfn> with an
// accessible tooltip (native title + aria-label + a visible dotted underline
// so it is discoverable, not just hover-only). Definitions live in one place.
// =====================================================================
const GLOSSARY: Record<string, string> = {
  SegWit:
    'Segregated Witness (BIP-141): a 2017 upgrade that moves the signature ("witness") into a separate part of the transaction, enabling cheaper fees and the bc1… address format.',
  'witness version':
    'A small number at the start of a SegWit output marking which script rules apply. Version 0 covers today\'s P2WPKH (bc1q…) and P2WSH addresses.',
  Base58Check:
    'An encoding for 1… addresses and WIF keys: take the payload, append 4 bytes of double-SHA-256 as a checksum, then write it in Base58 (digits/letters with 0, O, I, l removed to avoid look-alikes).',
  Bech32:
    'The encoding (BIP-173) behind bc1… SegWit addresses. Lowercase, groups of 5 bits, with a strong error-detecting checksum computed by a polynomial called the polymod.',
  polymod:
    'The polynomial calculation at the heart of the Bech32 checksum. It mixes every character so that a few mistyped characters are almost always caught.',
  WIF:
    'Wallet Import Format: a private key written as Base58Check with a 0x80 prefix (and a trailing 0x01 flag for compressed keys). Same secret as the raw hex, just harder to mistype.',
  'double-SHA-256':
    'SHA-256 applied twice, SHA-256(SHA-256(x)). Bitcoin uses its first 4 bytes as the Base58Check checksum.',
};
function term(name: string, display?: string): HTMLElement {
  const def = GLOSSARY[name];
  const node = el('dfn', {
    class: 'gloss',
    tabindex: '0',
    title: def ? `${name}: ${def}` : name,
    'aria-label': def ? `${name}. ${def}` : name,
    text: display ?? name,
  });
  return node;
}

// =====================================================================
// Live-announce region (single shared aria-live="polite" sink so SR users
// hear ad-hoc status messages without us sprinkling regions everywhere).
// =====================================================================
let announceTarget: HTMLElement | null = null;
function announce(msg: string): void {
  if (!announceTarget) return;
  // Clear-then-set so identical consecutive messages still trigger AT.
  announceTarget.textContent = '';
  setTimeout(() => {
    if (announceTarget) announceTarget.textContent = msg;
  }, 30);
}

// =====================================================================
// Copy-to-clipboard helper — inline icon button paired with any value.
// =====================================================================
function copyButton(getValue: () => string, label: string): HTMLButtonElement {
  const btn = el('button', {
    type: 'button',
    class: 'copy-btn secondary',
    'aria-label': `Copy ${label} to clipboard`,
    title: `Copy ${label}`,
  });
  // SVG icon — outline copy glyph, currentColor.
  btn.innerHTML =
    '<svg aria-hidden="true" focusable="false" viewBox="0 0 16 16" width="14" height="14">' +
    '<path fill="none" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round" ' +
    'd="M5 2h7v9H5zM3 5h2v9h7"/></svg><span class="copy-btn-text">Copy</span>';
  btn.addEventListener('click', async () => {
    const value = getValue();
    try {
      await navigator.clipboard.writeText(value);
      btn.classList.add('copy-btn--ok');
      const span = btn.querySelector<HTMLSpanElement>('.copy-btn-text');
      const prev = span ? span.textContent : null;
      if (span) span.textContent = 'Copied';
      announce(`${label} copied to clipboard`);
      setTimeout(() => {
        btn.classList.remove('copy-btn--ok');
        if (span) span.textContent = prev ?? 'Copy';
      }, 1400);
    } catch {
      announce(`Copy failed — your browser blocked clipboard access`);
    }
  });
  return btn;
}

// Convenience: a row with a label, monospace value, and copy button.
// Structured as <div><dt><dd> where the button lives INSIDE the <dd>, so
// the parent <dl> never has non-list-item direct descendants (axe-friendly).
function copyRow(label: string, value: string): HTMLElement {
  const row = el('div', { class: 'copy-row' });
  const dd = el('dd', {});
  dd.append(
    el('span', { class: 'mono copy-row-value', text: value }),
    copyButton(() => value, label),
  );
  row.append(el('dt', { text: label }), dd);
  return row;
}

// =====================================================================
// QR-code panel — renders inline SVG from src/qr.ts.
// =====================================================================
function qrPanel(label: string, value: string): HTMLElement {
  const card = el('div', { class: 'qr-card' });
  card.append(el('h4', { class: 'qr-card-title', text: label }));
  // Defaults give the ISO-required 4-module quiet zone and fixed
  // black-on-white colors — the SVG must not inherit theme colors, because an
  // inverted (light-on-dark) symbol fails in many scanners.
  const svg = renderQRSVG(encodeQR(value), {
    size: 168,
    ariaLabel: `${label} QR code`,
  });
  const holder = el('div', { class: 'qr-svg', html: svg });
  card.append(holder, el('div', { class: 'mono qr-card-value', text: value }));
  card.append(copyButton(() => value, label));
  return card;
}

// =====================================================================
// State
// =====================================================================
interface SeedState {
  mnemonic: string | null;
  seed: Uint8Array | null;
  master: HDKey | null;
  entropy: Uint8Array | null;
}

// =====================================================================
// Hero
// =====================================================================
function renderHero(): HTMLElement {
  // Fleet-standard hero: title block on the left, "why it matters" on the right.
  // Rendered as a <section> (not <header>) so it does not become a second
  // implicit banner landmark alongside the shared .cl-topbar header.
  const hero = el('section', { class: 'hero-panel' });

  // The theme-toggle stays in the DOM (hidden by the shared header CSS) so the
  // page's own theme JS keeps working; the shared bar's toggle drives it.
  hero.append(
    el('button', {
      id: 'theme-toggle',
      class: 'theme-toggle',
      type: 'button',
      'aria-label': 'Switch to light theme',
      text: '🌙',
    }),
  );

  const heroStd = el('header', { class: 'cl-hero' });
  const main = el('div', { class: 'cl-hero-main' });
  main.append(
    el('h1', { class: 'cl-hero-title', text: 'Bitcoin Wallet' }),
    el('p', {
      class: 'cl-hero-sub',
      text: 'secp256k1 · HASH160 · Base58Check · Bech32 · BIP-39 · BIP-32',
    }),
    el('p', {
      class: 'cl-hero-desc',
      text:
        'Runs the real derivation chain in your browser — 32 random bytes → secp256k1 public key → HASH160 → P2PKH & P2WPKH addresses, plus a BIP-39 mnemonic decoded to a BIP-32 master key and walked down a derivation path.',
    }),
  );
  const why = el('aside', { class: 'cl-hero-why', 'aria-label': 'Why it matters' });
  why.append(
    el('span', { class: 'cl-hero-why-label', text: 'WHY IT MATTERS' }),
    el('p', {
      class: 'cl-hero-why-text',
      text:
        'Those 12 words and 32 bytes ARE the money — anyone who sees them can spend your Bitcoin, and there is no reset. Knowing how the chain is built is how you tell a safe wallet from a trap, and why hardware keys exist.',
    }),
  );
  heroStd.append(main, why);
  hero.append(heroStd);

  hero.append(
    el('div', { class: 'hero-metric-row' }, [
      el('span', {
        class: 'hero-metric',
        text: 'Real secp256k1 · BIP-39 · BIP-32 · validated against the official test vectors',
      }),
    ]),
  );

  const details = el('details');
  details.append(
    el('summary', { text: 'Is this safe to use?' }),
    el('p', {
      text:
        "Honest answer: for learning, yes — for real funds, no. The cryptography is real, but a browser tab is not a secure place to generate or hold value. Never paste a seed phrase that controls real Bitcoin into any web page — including this one. Use a hardware wallet or audited wallet software for anything you can't afford to lose.",
    }),
  );
  hero.append(details);
  return hero;
}

// =====================================================================
// Key → Address
// =====================================================================
function renderKeyToAddress(): HTMLElement {
  const section = el('section', { class: 'lab-section', 'aria-labelledby': 'key-h2' });
  section.append(
    el('div', { class: 'section-heading-row' }, [
      el('h2', { id: 'key-h2', text: 'Key → Address' }),
      el('span', { class: 'section-kicker', text: 'secp256k1 · HASH160 · Base58Check · Bech32' }),
    ]),
    el('p', {
      text:
        'A private key is the secret. Everything else — public key, address, even the WIF backup — is derived from it. Click Generate to make a fresh key in your browser and watch each transform happen.',
    }),
    el('p', {
      html:
        '<strong>Curve, key, address, signature:</strong> secp256k1 supplies the group in which the public point is Q = d·G. The address formats below hash and encode that public key; they do not encrypt the private key. ' +
        '<a href="https://www.secg.org/sec2-v2.pdf">P-256 (secp256r1) is a different curve</a> and cannot be substituted while keeping the same keys or addresses. Bitcoin uses ECDSA for the legacy and SegWit v0 spends associated with these addresses; ' +
        '<a href="https://bips.dev/340/">BIP 340 Schnorr</a> uses the same secp256k1 curve for <a href="https://bips.dev/341/">Taproot</a>. This lab derives P2PKH and P2WPKH addresses; it does not construct Taproot addresses or sign transactions.',
    }),
  );

  const controls = el('div', { class: 'panel-card key-controls' });
  const generateBtn = el('button', {
    type: 'button',
    text: 'Generate key',
    'aria-label': 'Generate key: a new private key, and derive its address',
  });
  const warning = el('p', {
    class: 'key-warning',
    text: 'For learning only — keys generated here have only the entropy your browser provides. Do not fund them.',
  });
  controls.append(generateBtn, warning);
  section.append(controls);

  // Byte-flow animation (HIGH item): carry the real pubkey bytes through
  // SHA-256 → RIPEMD-160 → HASH160, then split into the two encoders so the
  // learner SEES both address types commit to the same 20-byte fingerprint.
  const flow: ByteFlow = byteFlowDiagram();
  const flowCard = el('div', { class: 'panel-card byteflow-card' });
  flowCard.append(
    el('h3', { class: 'card-title', text: 'Watch the bytes flow' }),
    el('p', {
      class: 'byteflow-help',
    }),
  );
  // Build the help sentence with an inline glossary term.
  const flowHelp = flowCard.querySelector<HTMLParagraphElement>('.byteflow-help');
  if (flowHelp) {
    flowHelp.append(
      document.createTextNode('One public key, hashed twice into a 20-byte fingerprint, then encoded two different ways. The '),
      term('Base58Check'),
      document.createTextNode(' branch makes the classic 1… address; the '),
      term('Bech32'),
      document.createTextNode(' branch makes the modern bc1… address. Both point at the SAME fingerprint — press Generate to watch it move.'),
    );
  }
  flowCard.append(flow.root);
  section.append(flowCard);

  // aria-live wrapper around all stage values
  const pipelineLive = el('div', {
    class: 'pipeline-live',
    'aria-live': 'polite',
    'aria-atomic': 'false',
  });
  const pipelineList = el('ol', { class: 'pipeline-list' });
  for (const step of PIPELINE_STEPS) {
    const li = el('li', { class: 'pipeline-step' });
    li.append(
      el('div', { class: 'pipeline-step-head' }, [
        el('span', { class: 'pipeline-step-num', text: String(step.ordinal) }),
        el('span', { class: 'pipeline-step-label', text: step.label }),
      ]),
      el('p', { class: 'pipeline-step-detail', text: step.detail }),
    );
    const valueWrap = el('div', { class: 'pipeline-step-value-wrap' });
    const value = el('pre', {
      class: 'pipeline-step-value mono',
      text: '—',
      'data-step': String(step.ordinal),
    });
    valueWrap.append(value);
    li.append(valueWrap);
    pipelineList.append(li);
  }
  pipelineLive.append(pipelineList);
  section.append(pipelineLive);

  // QR row for the two real addresses — shown after first generation.
  const qrRow = el('div', { class: 'qr-row', 'aria-live': 'polite' });
  section.append(qrRow);

  function fillPipeline(bundle: AddressBundle): void {
    const blocks: { value: string; copy: string }[] = [
      {
        value: `priv hex   ${bundle.privKeyHex}\nWIF        ${bundle.wif}`,
        copy: bundle.privKeyHex,
      },
      { value: `pubkey (compressed, 33 bytes)\n${bundle.pubKeyHex}`, copy: bundle.pubKeyHex },
      { value: `HASH160 (20 bytes)\n${bundle.hash160Hex}`, copy: bundle.hash160Hex },
      { value: `P2PKH (mainnet)\n${bundle.p2pkh}`, copy: bundle.p2pkh },
      { value: `P2WPKH (mainnet, BIP-173)\n${bundle.p2wpkh}`, copy: bundle.p2wpkh },
    ];
    const labels = ['private key', 'public key', 'HASH160', 'P2PKH address', 'P2WPKH address'];
    pipelineList.querySelectorAll<HTMLElement>('.pipeline-step-value-wrap').forEach((wrap, idx) => {
      wrap.replaceChildren();
      const pre = el('pre', {
        class: 'pipeline-step-value mono',
        text: blocks[idx]?.value ?? '—',
        'data-step': String(idx + 1),
      });
      const btn = copyButton(() => blocks[idx]?.copy ?? '', labels[idx]);
      wrap.append(pre, btn);
    });

    qrRow.replaceChildren(qrPanel('P2PKH', bundle.p2pkh), qrPanel('P2WPKH', bundle.p2wpkh));
    flow.run(hexToBytes(bundle.pubKeyHex), bundle.p2pkh, bundle.p2wpkh);
    announce(
      `Fresh key derived. P2PKH ${bundle.p2pkh.slice(0, 6)} ellipsis. P2WPKH ${bundle.p2wpkh.slice(0, 8)} ellipsis.`,
    );
  }

  generateBtn.addEventListener('click', () => {
    try {
      const priv = randomPrivateKey();
      fillPipeline(deriveAddress(priv));
    } catch (err) {
      console.error('Generate key failed:', err);
    }
  });

  try {
    fillPipeline(deriveAddress(randomPrivateKey()));
  } catch (err) {
    console.warn('Initial derive failed:', err);
  }

  return section;
}

// =====================================================================
// Derivation-tree visual (Item 8)
// =====================================================================
function renderDerivationTree(): HTMLElement {
  // role="group", not a bare div: `aria-label` on a role-less element is
  // PROHIBITED and browsers discard it, so this diagram reached a screen reader
  // with no name at all. axe files that under `incomplete`, never `violations`,
  // which is why a violations-only gate never mentioned it.
  const tree = el('div', {
    class: 'derivation-tree',
    role: 'group',
    'aria-label': 'BIP-44 derivation path',
  });
  PATH_STEPS.forEach((step, i) => {
    const node = el('div', {
      class: 'tree-node' + (step.hardened ? ' tree-node--hardened' : ''),
    });
    node.append(
      el('span', { class: 'tree-node-segment mono', text: step.segment }),
      el('span', { class: 'tree-node-name', text: step.name }),
      el('span', { class: 'tree-node-detail', text: step.detail }),
    );
    tree.append(node);
    if (i < PATH_STEPS.length - 1) {
      tree.append(el('span', { class: 'tree-arrow', 'aria-hidden': 'true', text: '→' }));
    }
  });
  return tree;
}

// =====================================================================
// Memorize-and-test (Item 7)
// =====================================================================
function renderMemorizeMode(getWords: () => string[]): HTMLElement {
  const card = el('div', { class: 'panel-card memorize-card' });
  card.append(
    el('h3', { class: 'card-title', text: 'Verify your written backup' }),
    el('p', {
      class: 'memorize-help',
      text:
        'Write the phrase down first, then click Start \u2014 the words hide and reappear shuffled below, and you click them back in order against your copy. Wallets run a confirmation step like this at setup to catch a backup that was recorded wrong. It is a check on what you wrote, not advice to rely on memory: a phrase that lives only in your head has no backup at all.',
    }),
  );

  const liveStatus = el('p', { class: 'memorize-status', 'aria-live': 'polite' });
  const slots = el('ol', { class: 'memorize-slots' });
  const bank = el('div', {
    class: 'memorize-bank',
    role: 'group',
    'aria-label': 'Shuffled words to choose from',
  });
  const startBtn = el('button', { type: 'button', text: 'Start the drill', class: 'secondary' });
  const resetBtn = el('button', { type: 'button', text: 'Reset', class: 'secondary' });
  const resetRow = el('div', { class: 'memorize-controls' }, [startBtn, resetBtn]);

  let target: string[] = [];
  let placed: number = 0;
  // A wrong guess schedules a revert of the slot it landed in. If the learner
  // answers again before it fires, that timer must be cancelled — otherwise it
  // wipes a slot that has since been filled CORRECTLY, leaving a green slot
  // showing an em dash.
  let errTimer: number | null = null;
  function clearErrTimer(): void {
    if (errTimer !== null) {
      clearTimeout(errTimer);
      errTimer = null;
    }
  }

  function reset(): void {
    clearErrTimer();
    target = [];
    placed = 0;
    slots.replaceChildren();
    bank.replaceChildren();
    liveStatus.textContent = '';
  }

  function build(): void {
    reset();
    target = getWords();
    if (target.length === 0) {
      liveStatus.textContent = 'Generate a mnemonic above first.';
      announce('Generate a mnemonic above before starting the drill.');
      return;
    }
    target.forEach((_, i) => {
      const slot = el('li', { class: 'memorize-slot', 'data-idx': String(i) });
      slot.append(el('span', { class: 'memorize-slot-num', text: String(i + 1).padStart(2, '0') }));
      slot.append(el('span', { class: 'memorize-slot-word', text: '—' }));
      slots.append(slot);
    });
    const shuffled = target.slice();
    for (let i = shuffled.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    for (const word of shuffled) {
      const chip = el('button', {
        type: 'button',
        class: 'memorize-chip',
        text: word,
        'data-word': word,
      });
      chip.addEventListener('click', () => choose(chip, word));
      bank.append(chip);
    }
    liveStatus.textContent = 'Drill started — click the words in order.';
    announce('Drill started. Click the words in their original order.');
  }

  function choose(chip: HTMLButtonElement, word: string): void {
    if (placed >= target.length) return;
    const expected = target[placed];
    const slot = slots.querySelector<HTMLElement>(`[data-idx="${placed}"]`);
    if (!slot) return;
    const slotWord = slot.querySelector<HTMLElement>('.memorize-slot-word');
    clearErrTimer();
    slot.classList.remove('memorize-slot--err');
    if (slotWord) slotWord.textContent = word;
    if (word === expected) {
      slot.classList.add('memorize-slot--ok');
      chip.disabled = true;
      chip.classList.add('memorize-chip--used');
      placed++;
      if (placed === target.length) {
        liveStatus.textContent = '✓ Perfect — every word in order.';
        announce('Drill complete. Every word was placed correctly.');
      } else {
        liveStatus.textContent = `Placed ${placed} of ${target.length}.`;
      }
    } else {
      slot.classList.add('memorize-slot--err');
      announce(`Wrong word for slot ${placed + 1}. Expected ${expected}.`);
      liveStatus.textContent = `That word is out of order for slot ${placed + 1}. Try again.`;
      errTimer = window.setTimeout(() => {
        errTimer = null;
        slot.classList.remove('memorize-slot--err');
        if (slotWord) slotWord.textContent = '—';
      }, 1200);
    }
  }

  startBtn.addEventListener('click', build);
  resetBtn.addEventListener('click', reset);

  card.append(resetRow, liveStatus, slots, bank);
  return card;
}

// =====================================================================
// 5-address HD view (Item 6)
// =====================================================================
function renderAddressList(getSeed: () => Uint8Array | null, basePath: string): HTMLElement {
  const card = el('div', { class: 'panel-card address-list-card' });
  card.append(
    el('h3', { class: 'card-title', text: 'Your first five receive addresses' }),
    el('p', {
      class: 'address-list-help',
      text: `Same seed, indices 0\u20134 of ${basePath.replace(/\/\d+$/, '/n')} \u2014 bumping the last segment is exactly how a wallet hands out a fresh receive address from one backup.`,
    }),
  );

  const table = el('table', { class: 'math-table address-list-table' });
  table.append(
    el('thead', {}, [
      el('tr', {}, [
        el('th', { text: 'Index' }),
        el('th', { text: 'P2PKH (1…)' }),
        el('th', { text: 'P2WPKH (bc1…)' }),
        el('th', { text: '' }),
      ]),
    ]),
  );
  const tbody = el('tbody', { 'aria-live': 'polite' });
  table.append(tbody);
  card.append(el('div', { class: 'table-wrap', tabindex: '0' }, [table]));

  function refresh(): void {
    const seed = getSeed();
    tbody.replaceChildren();
    if (!seed) {
      const row = el('tr', {}, [
        el('td', { colspan: '4', class: 'address-list-empty', text: 'Generate a mnemonic above to see the first five addresses derived from one seed.' }),
      ]);
      tbody.append(row);
      return;
    }
    const parts = basePath.split('/');
    for (let i = 0; i < 5; i++) {
      parts[parts.length - 1] = String(i);
      const path = parts.join('/');
      const hd = derivePath(seed, path);
      const bundle = deriveAddress(hd.privateKey);
      const row = el('tr', {});
      row.append(
        el('td', { class: 'mono', text: String(i) }),
        el('td', { class: 'mono', text: bundle.p2pkh }),
        el('td', { class: 'mono', text: bundle.p2wpkh }),
      );
      const actions = el('td', { class: 'address-list-actions' });
      actions.append(
        copyButton(() => bundle.p2pkh, `P2PKH at index ${i}`),
        copyButton(() => bundle.p2wpkh, `P2WPKH at index ${i}`),
      );
      row.append(actions);
      tbody.append(row);
    }
  }

  // The bc1 column is derived from the BIP-44 tree, and that is not what a real
  // wallet does. Say so here rather than letting the table imply otherwise: the
  // page's own path gloss already calls 44' "a P2PKH-style account tree".
  const purposeNote = el('div', { class: 'purpose-note' });
  purposeNote.append(
    el('p', {
      class: 'address-list-help',
      html:
        'Both columns come from <span class="mono">' +
        basePath.replace(/\/\d+$/, '/n') +
        '</span>, the BIP-44 <em>legacy</em> subtree \u2014 which shows that one HASH160 has two encodings, ' +
        'but is <strong>not</strong> how wallets are laid out. Real wallets keep each output type in its own ' +
        'purpose subtree so recovery software knows which type to scan for, and a <span class="mono">bc1q\u2026</span> ' +
        'address derived under <span class="mono">44\u2019</span> is a perfectly valid address a restored wallet ' +
        'would very likely never look for. This lab implements the <span class="mono">44\u2019</span> row only:',
    }),
  );
  const purposeTable = el('table', { class: 'math-table purpose-table' });
  purposeTable.append(
    el('thead', {}, [
      el('tr', {}, [
        el('th', { text: 'Purpose' }),
        el('th', { text: 'Account type' }),
        el('th', { text: 'Standard path' }),
        el('th', { text: 'Address' }),
      ]),
    ]),
  );
  const purposeBody = el('tbody', {});
  for (const row of PURPOSE_PATHS) {
    const tr = el('tr', { 'data-purpose': row.purpose });
    tr.append(
      el('td', { class: 'mono', text: row.purpose }),
      el('td', { text: row.name }),
      el('td', { class: 'mono', text: row.path }),
      el('td', { class: 'mono', text: row.address }),
    );
    purposeBody.append(tr);
  }
  purposeTable.append(purposeBody);
  purposeNote.append(el('div', { class: 'table-wrap', tabindex: '0' }, [purposeTable]));
  card.append(purposeNote);

  refresh();
  return Object.assign(card, { refresh });
}

// =====================================================================
// Seed phrase → wallet
// =====================================================================
function renderSeedSection(): HTMLElement {
  const section = el('section', { class: 'lab-section', 'aria-labelledby': 'seed-h2' });
  section.append(
    el('div', { class: 'section-heading-row' }, [
      el('h2', { id: 'seed-h2', text: 'Seed phrase → HD wallet' }),
      el('span', { class: 'section-kicker', text: 'BIP-39 · BIP-32 · derivation paths' }),
    ]),
    el('p', {
      text:
        'Modern wallets are hierarchical-deterministic: one seed phrase deterministically derives every address you will ever use. Generate a phrase, watch it stretch into a seed, then walk a derivation path to a real address.',
    }),
  );

  // Pipeline (BIP-39/BIP-32 chain)
  const chain = el('ol', { class: 'pipeline-list' });
  for (const step of SEED_STEPS) {
    const li = el('li', { class: 'pipeline-step' });
    li.append(
      el('div', { class: 'pipeline-step-head' }, [
        el('span', { class: 'pipeline-step-num', text: String(step.ordinal) }),
        el('span', { class: 'pipeline-step-label', text: step.label }),
      ]),
      el('p', { class: 'pipeline-step-detail', text: step.detail }),
    );
    chain.append(li);
  }
  section.append(chain);

  // Derivation-tree visual (Item 8)
  section.append(
    el('div', { class: 'panel-card tree-card' }, [
      el('h3', { class: 'card-title', text: 'BIP-44 path breakdown' }),
      el('p', {
        class: 'tree-help',
        text: 'The default path is more than a string — each segment encodes a wallet decision.',
      }),
      renderDerivationTree(),
    ]),
  );

  const state: SeedState = { mnemonic: null, seed: null, master: null, entropy: null };

  // Generate-mnemonic control
  const generateRow = el('div', { class: 'panel-card seed-controls' });
  const genBtn = el('button', { type: 'button', text: 'Generate mnemonic (12 words)' });
  generateRow.append(genBtn);
  section.append(generateRow);

  // Mnemonic card
  const mnemonicCard = el('div', { class: 'panel-card mnemonic-card', 'aria-live': 'polite' });
  mnemonicCard.append(el('h3', { class: 'card-title', text: 'Your fresh mnemonic' }));
  // The role is applied when the words arrive, not before. An empty
  // `role="list"` has no `listitem` children, which axe reports as
  // `aria-required-children` — and at first paint this grid is empty, so the
  // lab shipped that on every load. `setMnemonicRole` below promotes it.
  const wordGrid = el('div', { class: 'mnemonic-grid', role: 'group' });
  const phraseRow = el('div', { class: 'mnemonic-phrase-row' });
  const phraseLine = el('div', { class: 'mono mnemonic-phrase', text: '— click Generate —' });
  phraseRow.append(phraseLine);
  const phraseCopy = copyButton(() => state.mnemonic ?? '', 'mnemonic phrase');
  phraseRow.append(phraseCopy);
  const seedRow = el('div', { class: 'mnemonic-line-row' });
  const seedLine = el('div', { class: 'mono mnemonic-seed', text: 'seed: —' });
  seedRow.append(seedLine, copyButton(() => (state.seed ? bytesToHex(state.seed) : ''), 'BIP-39 seed (hex)'));
  const masterRow = el('div', { class: 'mnemonic-line-row' });
  const masterLine = el('div', { class: 'mono mnemonic-master', text: 'BIP-32 master priv: —' });
  masterRow.append(
    masterLine,
    copyButton(() => (state.master ? bytesToHex(state.master.privateKey) : ''), 'BIP-32 master private key'),
  );
  mnemonicCard.append(wordGrid, phraseRow, seedRow, masterRow);
  section.append(mnemonicCard);

  // BIP-39 encoder strip (HIGH item): 132 bit-cells → twelve 11-bit bands →
  // words + checksum. Flip a bit to watch a word and the checksum change.
  const strip: Bip39Strip = bip39Strip(WORDLIST);
  const stripCard = el('div', { class: 'panel-card bip39strip-card' });
  const stripHead = el('div', { class: 'bip39strip-head' });
  stripHead.append(el('h3', { class: 'card-title', text: 'Bits → words: the BIP-39 encoder' }));
  const mangleBtn = el('button', {
    type: 'button',
    class: 'secondary bip39-mangle-btn',
    text: 'Mangle the last word',
    'aria-label': 'Mangle the last word: swap it for a wrong one and watch the checksum reject the phrase',
    disabled: true,
  });
  // The counterweight to "Mangle the last word". That button searches for a
  // corruption the checksum CATCHES, which made the page's own demonstration
  // agree with a claim that is false: a wrong word passes about 1 time in 16.
  // This one searches for a corruption the checksum MISSES, and there is always
  // one to find (about 8 of the 128 single-bit flips survive).
  const missBtn = el('button', {
    type: 'button',
    class: 'secondary bip39-miss-btn',
    text: 'Find a change the checksum misses',
    'aria-label':
      'Find a change the checksum misses: change one word in a way the 4-bit checksum does not detect, so the phrase still passes',
    disabled: true,
  });
  stripHead.append(mangleBtn, missBtn);
  stripCard.append(stripHead, strip.root);
  const missNote = el('p', { class: 'bip39-miss-note', hidden: true, 'aria-live': 'polite' });
  stripCard.append(missNote);
  section.append(stripCard);

  // Memorize-and-test (Item 7)
  const memorize = renderMemorizeMode(() =>
    state.mnemonic ? state.mnemonic.split(/\s+/) : [],
  );
  section.append(memorize);

  // Validate-mnemonic
  const validateCard = el('div', { class: 'panel-card validate-card' });
  validateCard.append(
    el('h3', { class: 'card-title', text: 'Validate a mnemonic' }),
    el('p', {
      class: 'validate-help',
      text:
        'Paste a 12/15/18/21/24-word phrase to see the BIP-39 checksum check pass or fail. (Do not paste a real wallet phrase — never expose a phrase that controls real funds.)',
    }),
  );
  validateCard.append(
    el('label', { class: 'visually-hidden', for: 'validate-input', text: 'Mnemonic to validate' }),
  );
  const validateInput = el('textarea', {
    id: 'validate-input',
    class: 'mnemonic-input mono',
    rows: 2,
    placeholder: 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about',
  });
  const validateBtn = el('button', { type: 'button', text: 'Validate', class: 'secondary' });
  const validateStatus = el('span', {
    class: 'scenario-status scenario-status--pending',
    text: 'awaiting input',
    'aria-live': 'polite',
  });
  validateCard.append(validateInput, el('div', { class: 'validate-row' }, [validateBtn, validateStatus]));
  section.append(validateCard);

  // The badge is a verdict about ONE exact phrase. Editing the textarea makes
  // it a verdict about nothing, so it has to retire the moment the text stops
  // matching what was actually checked — otherwise a green "checksum valid"
  // keeps sitting above a phrase nobody validated.
  let validatedText: string | null = null;
  function paintValidateVerdict(text: string, ok: boolean): void {
    validatedText = text;
    validateStatus.className =
      'scenario-status ' + (ok ? 'scenario-status--valid' : 'scenario-status--invalid');
    validateStatus.textContent = ok ? 'checksum valid' : 'invalid (bad word or checksum)';
  }
  function resetValidateVerdict(): void {
    validatedText = null;
    validateStatus.className = 'scenario-status scenario-status--pending';
    validateStatus.textContent = 'awaiting input';
  }
  validateInput.addEventListener('input', () => {
    if (validatedText === null || validateInput.value === validatedText) return;
    resetValidateVerdict();
    announce('Phrase edited — the previous checksum result no longer applies. Validate again.');
  });

  // Derive-along-path
  const deriveCard = el('div', { class: 'panel-card derive-card' });
  deriveCard.append(
    el('h3', { class: 'card-title', text: 'Walk a derivation path' }),
    el('p', {
      class: 'derive-help',
      text:
        "After generating a mnemonic above, the path field is unlocked. Edit the full path to derive that exact key. The receive index edits its final segment and preserves a hardened suffix. The path m selects the master key.",
    }),
  );

  const pathLabel = el('label', { class: 'derive-label', for: 'path-input', text: 'Path' });
  const pathInput = el('input', {
    type: 'text',
    id: 'path-input',
    class: 'mono path-input',
    value: DEFAULT_DERIVATION_PATH,
  });
  const indexLabel = el('label', { class: 'derive-label', for: 'index-input', text: 'Receive index' });
  const indexInput = el('input', {
    type: 'number',
    id: 'index-input',
    class: 'mono index-input',
    value: '0',
    min: 0,
    max: 2147483647,
  });
  const deriveBtn = el('button', { type: 'button', text: 'Derive address', class: 'secondary' });
  deriveCard.append(
    el('div', { class: 'derive-row' }, [pathLabel, pathInput, indexLabel, indexInput, deriveBtn]),
    el('p', {
      class: 'derive-keyboard-hint',
      text: 'Tip: focus the receive index and press ↑/↓ to step through the next addresses from the same seed.',
    }),
  );

  const derivedOut = el('div', { class: 'derived-out', 'aria-live': 'polite' });
  const derivedSummary = el('div', {
    class: 'mono derived-summary',
    text: 'Generate a mnemonic above to begin.',
  });
  const derivedBundle = el('dl', { class: 'derived-bundle' });
  // Unify note (MEDIUM item): reassures the learner the leaf is an ordinary key.
  const derivedUnify = el('p', { class: 'derive-unify', hidden: true });
  derivedUnify.append(
    document.createTextNode('This leaf is just a 32-byte private key. From here it runs the '),
    el('strong', { text: 'exact same Key → Address pipeline' }),
    document.createTextNode(' shown at the top of the page — HASH160 → P2PKH & P2WPKH. HD derivation does not make a new KIND of address; it only chooses which private key goes in.'),
  );
  derivedOut.append(derivedSummary, derivedUnify, derivedBundle);
  deriveCard.append(derivedOut);
  // QR pair for the derived path
  const derivedQrRow = el('div', { class: 'qr-row', 'aria-live': 'polite' });
  deriveCard.append(derivedQrRow);
  section.append(deriveCard);

  // 5-address HD view (Item 6)
  const addressList = renderAddressList(() => state.seed, DEFAULT_DERIVATION_PATH);
  section.append(addressList);

  // ---- behaviour ----
  function renderMnemonic(mnemonic: string, entropy?: Uint8Array): void {
    state.mnemonic = mnemonic;
    state.entropy = entropy ?? null;
    state.seed = mnemonicToSeed(mnemonic);
    state.master = masterKeyFromSeed(state.seed);
    if (entropy) {
      strip.render(entropy);
      mangleBtn.disabled = false;
      missBtn.disabled = false;
      missNote.hidden = true;
      missNote.textContent = '';
    }

    wordGrid.replaceChildren();
    const words = mnemonic.split(' ');
    // Promote to a real list only now that it has items to hold. See the
    // `role: 'group'` note where wordGrid is created.
    wordGrid.setAttribute('role', 'list');
    words.forEach((w, i) => {
      const cell = el('div', { class: 'mnemonic-word', role: 'listitem' });
      cell.append(
        el('span', { class: 'mnemonic-word-num', text: String(i + 1).padStart(2, '0') }),
        el('span', { class: 'mnemonic-word-text', text: w }),
      );
      wordGrid.append(cell);
    });
    phraseLine.textContent = mnemonic;
    seedLine.textContent =
      'seed (PBKDF2-HMAC-SHA512, 2048 iter, salt="mnemonic"):\n' + bytesToHex(state.seed);
    masterLine.textContent =
      'BIP-32 master priv:\n' +
      bytesToHex(state.master.privateKey) +
      '\nchain code:\n' +
      bytesToHex(state.master.chainCode);

    announce('Fresh 12-word mnemonic generated. Seed and master key derived.');
    derive();
    (addressList as unknown as { refresh: () => void }).refresh();
  }

  function derive(source: 'path' | 'index' = 'path'): void {
    derivedBundle.replaceChildren();
    derivedQrRow.replaceChildren();
    derivedUnify.hidden = true;
    if (!state.seed) {
      derivedSummary.textContent = 'Generate a mnemonic above to begin.';
      return;
    }
    let basePath = pathInput.value.trim();
    if (!basePath.startsWith('m')) {
      derivedSummary.textContent = "Path must start with 'm', e.g. m/44'/0'/0'/0/0";
      announce("Invalid path. It must start with m.");
      return;
    }
    const parts = basePath.split('/');
    const last = parts[parts.length - 1];
    const suffix = last.endsWith("'") || last.endsWith('h') ? last.slice(-1) : '';
    indexInput.disabled = basePath === 'm';
    if (source === 'index' && !indexInput.disabled) {
      const rawIndex = indexInput.value.trim();
      const value = Number(rawIndex);
      if (rawIndex === '' || !Number.isInteger(value) || value < 0) {
        derivedSummary.textContent = 'Index must be a non-negative integer.';
        announce('Index must be a non-negative integer.');
        return;
      }
      if (value >= 2 ** 31) {
        derivedSummary.textContent = 'Path error: receive index is out of range — the index must be below 2^31.';
        announce(derivedSummary.textContent);
        return;
      }
      // A receive-index edit only replaces an existing numeric segment.
      if (parts.length > 1 && /^\d+['h]?$/.test(last)) {
        parts[parts.length - 1] = String(value) + suffix;
        basePath = parts.join('/');
        pathInput.value = basePath;
      }
    }
    let hdKey: HDKey;
    try {
      hdKey = derivePath(state.seed, basePath);
    } catch (err) {
      derivedSummary.textContent = 'Path error: ' + (err instanceof Error ? err.message : String(err));
      announce('Path error: ' + (err instanceof Error ? err.message : 'unknown'));
      return;
    }
    if (source === 'path') indexInput.value = basePath === 'm' ? '' : String(Number(suffix ? last.slice(0, -1) : last));
    const bundle = deriveAddress(hdKey.privateKey);
    derivedSummary.textContent = 'Derived along ' + basePath;
    derivedUnify.hidden = false;
    derivedBundle.append(
      copyRow('priv hex', bundle.privKeyHex),
      copyRow('WIF', bundle.wif),
      copyRow('pubkey (compressed)', bundle.pubKeyHex),
      copyRow('HASH160', bundle.hash160Hex),
      copyRow('P2PKH (1…)', bundle.p2pkh),
      copyRow('P2WPKH (bc1…)', bundle.p2wpkh),
    );
    derivedQrRow.replaceChildren(qrPanel('P2PKH', bundle.p2pkh), qrPanel('P2WPKH', bundle.p2wpkh));
    announce(`Derived address at ${basePath}. P2PKH ${bundle.p2pkh.slice(0, 6)} ellipsis.`);
  }

  genBtn.addEventListener('click', () => {
    try {
      const entropy = new Uint8Array(16);
      crypto.getRandomValues(entropy);
      renderMnemonic(entropyToMnemonic(entropy, WORDLIST), entropy);
    } catch (err) {
      console.error('Generate mnemonic failed:', err);
    }
  });

  // "Mangle the last word" — one-click typo demo. Flips a bit in the strip so
  // the last word changes and the BIP-39 checksum badge flips to invalid,
  // then mirrors the broken phrase into the validate box and runs it through
  // the real validateMnemonic path so the learner sees both fail together.
  mangleBtn.addEventListener('click', () => {
    if (!state.mnemonic) return;
    const newLast = strip.mangleLast();
    const mangled = strip.getWords().join(' ');
    validateInput.value = mangled;
    const ok = validateMnemonic(mangled, WORDLIST);
    paintValidateVerdict(mangled, ok);
    announce(
      ok
        ? `Last word changed to ${newLast}, but this phrase still happens to carry a valid checksum.`
        : `Last word changed to ${newLast}. The BIP-39 checksum now fails — a real wallet would reject this phrase.`,
    );
  });

  // The honest half of the checksum lesson: a corruption the 4 bits do not see.
  missBtn.addEventListener('click', () => {
    if (!state.mnemonic) return;
    const before = strip.getWords();
    const hit = strip.mangleUndetected();
    if (!hit) {
      missNote.hidden = false;
      missNote.textContent = NO_UNDETECTED_CHANGE_NOTE;
      announce('No undetected single-word change exists for this phrase.');
      return;
    }
    const changed = strip.getWords().join(' ');
    validateInput.value = changed;
    const ok = validateMnemonic(changed, WORDLIST);
    paintValidateVerdict(changed, ok);
    missNote.hidden = false;
    missNote.textContent =
      `Word ${hit.position} changed from "${before[hit.position - 1]}" to "${hit.word}" \u2014 a different ` +
      `phrase, a different wallet, and the checksum still says valid. ${hit.candidates} of the 128 ` +
      'single-bit changes to this phrase are invisible to it, because only 4 bits are checked. ' +
      'A valid checksum means the phrase was probably typed cleanly; it is not proof that it is your phrase.';
    announce(
      `Word ${hit.position} changed to ${hit.word} and the checksum still validates. ` +
        'The checksum detects most typos, not all of them.',
    );
  });

  validateBtn.addEventListener('click', () => {
    const input = validateInput.value.trim();
    if (!input) {
      resetValidateVerdict();
      announce('Awaiting mnemonic input.');
      return;
    }
    const ok = validateMnemonic(input, WORDLIST);
    // Pin the verdict to the raw field contents, so any later edit — including
    // one that only changes whitespace — retires it.
    paintValidateVerdict(validateInput.value, ok);
    announce(ok ? 'Mnemonic checksum is valid.' : 'Mnemonic is invalid — bad word or checksum.');
  });

  deriveBtn.addEventListener('click', () => derive(!indexInput.disabled && (!indexInput.validity.valid || indexInput.value === '') ? 'index' : 'path'));
  pathInput.addEventListener('input', () => derive('path'));
  pathInput.addEventListener('change', () => derive('path'));
  indexInput.addEventListener('input', () => derive('index'));
  indexInput.addEventListener('change', () => derive('index'));

  return section;
}

// =====================================================================
// Known-answer vectors panel — recomputes the published BIP-32/BIP-39
// constants live and shows a pass badge. Newcomers do not trust browser
// crypto; reproducing the spec's own numbers builds that trust.
// =====================================================================
function renderKatPanel(): HTMLElement {
  const card = el('div', { class: 'panel-card kat-card' });
  card.append(
    el('h3', { class: 'card-title', text: 'Verified against the official spec' }),
    el('p', {
      class: 'kat-help',
      text:
        'Everything here is recomputed in your browser at page load and checked against the constants published in the BIP standards. Green means this page reproduces the spec exactly — the same discipline real wallet implementations use.',
    }),
  );

  interface Vector {
    label: string;
    source: string;
    /** Truncated for display only — `ok` is decided on the FULL values. */
    got: string;
    expected: string;
    /** Whole-value comparison against the published constant. */
    ok: boolean;
  }
  const vectors: Vector[] = [];
  const shorten = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '…' : s);

  // 1) privkey = 1 → canonical P2PKH address.
  try {
    const one = new Uint8Array(32);
    one[31] = 1;
    const b = deriveAddress(one);
    const expected = '1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH';
    vectors.push({
      label: 'privkey = 1 → P2PKH',
      source: 'textbook secp256k1 base point',
      got: b.p2pkh,
      expected,
      ok: b.p2pkh === expected,
    });
  } catch (err) {
    console.error('KAT privkey=1 failed:', err);
  }

  // 2) BIP-39 Trezor vector: the abandon…about phrase + TREZOR. The badge
  //    compares all 64 bytes of the derived seed; only the display is trimmed.
  try {
    const m =
      'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';
    const seedHex = bytesToHex(mnemonicToSeed(m, 'TREZOR'));
    // BIP-39 official vector: all-zero entropy, passphrase "TREZOR".
    const expSeed =
      'c55257c360c07c72029aebc1b53c05ed0362ada38ead3e3e9efa3708e53495531f09a6987599d18264c1e1c92f2cf141630c7a3c4ab7c81b2f001698e7463b04';
    vectors.push({
      label: 'BIP-39 seed (64 bytes)',
      source: '"abandon ×11 about" + passphrase TREZOR',
      got: shorten(seedHex, 16),
      expected: shorten(expSeed, 16),
      ok: seedHex === expSeed,
    });
  } catch (err) {
    console.error('KAT BIP-39 failed:', err);
  }

  // 3) BIP-32 Test Vector 1: xprv AND xpub at a mixed hardened/normal path.
  try {
    const seed = hexToBytes('000102030405060708090a0b0c0d0e0f');
    const k = derivePath(seed, "m/0'/1/2'/2/1000000000");
    const xprv = serializeXprv(k);
    const xpub = serializeXpub(k);
    const expXprv =
      'xprvA41z7zogVVwxVSgdKUHDy1SKmdb533PjDz7J6N6mV6uS3ze1ai8FHa8kmHScGpWmj4WggLyQjgPie1rFSruoUihUZREPSL39UNdE3BBDu76';
    const expXpub =
      'xpub6H1LXWLaKsWFhvm6RVpEL9P4KfRZSW7abD2ttkWP3SSQvnyA8FSVqNTEcYFgJS2UaFcxupHiYkro49S8yGasTvXEYBVPamhGW6cFJodrTHy';
    vectors.push({
      label: "BIP-32 Vector 1 xprv + xpub (m/0'/1/2'/2/1000000000)",
      source: 'seed 000102…0f',
      got: shorten(xprv, 12),
      expected: shorten(expXprv, 12),
      ok: xprv === expXprv && xpub === expXpub,
    });
  } catch (err) {
    console.error('KAT BIP-32 failed:', err);
  }

  const list = el('ul', { class: 'kat-list' });
  for (const v of vectors) {
    const ok = v.ok;
    const item = el('li', { class: 'kat-item' });
    const badge = el('span', {
      class: 'scenario-status ' + (ok ? 'scenario-status--valid' : 'scenario-status--invalid'),
      text: ok ? '✓ match' : '✗ mismatch',
    });
    const body = el('div', { class: 'kat-body' });
    body.append(
      el('span', { class: 'kat-label', text: v.label }),
      el('span', { class: 'kat-source', text: v.source }),
      el('span', { class: 'kat-values mono', text: `got ${v.got}  ·  spec ${v.expected}` }),
    );
    item.append(badge, body);
    list.append(item);
  }
  card.append(list);
  return card;
}

// =====================================================================
// Understand it
// =====================================================================
function renderConcepts(): HTMLElement {
  const section = el('section', { class: 'lab-section', 'aria-labelledby': 'concepts-h2' });
  section.append(
    el('div', { class: 'section-heading-row' }, [
      el('h2', { id: 'concepts-h2', text: 'Understand it' }),
      el('span', { class: 'section-kicker', text: 'WIF · hardened paths · xpub · checksum' }),
    ]),
    el('p', {
      text:
        'A handful of vocabulary will make every wallet UI in the ecosystem readable. These are the ideas you will see again in any serious wallet, hardware or software.',
    }),
  );

  // Jargon strip (LOW item): the spike terms, each a hover/focus glossary dfn,
  // so a true newcomer meets a definition the first time the word appears.
  const jargon = el('div', { class: 'panel-card jargon-card' });
  jargon.append(
    el('h3', { class: 'card-title', text: 'Jargon, defined' }),
    el('p', {
      class: 'jargon-help',
      text: 'Hover or focus any underlined term for a one-line definition — no need to leave the page.',
    }),
  );
  const jargonRow = el('p', { class: 'jargon-row' });
  const terms = ['SegWit', 'witness version', 'Base58Check', 'Bech32', 'polymod', 'WIF', 'double-SHA-256'];
  terms.forEach((t, i) => {
    jargonRow.append(term(t));
    if (i < terms.length - 1) jargonRow.append(document.createTextNode(' · '));
  });
  jargon.append(jargonRow);
  section.append(jargon);

  const grid = el('div', { class: 'reuse-grid' });
  for (const c of CONCEPTS) {
    const card = el('div', { class: 'panel-card concept-card' });
    card.append(el('h3', { class: 'card-title', text: c.title }), el('p', { text: c.body }));
    grid.append(card);
  }
  section.append(grid);

  // Known-answer vectors panel (LOW item): surface the "this matches the
  // official spec" reassurance in the UI, computed live in the browser — not
  // hardcoded. If any recomputation ever drifts from the published constant
  // the badge turns red, so this doubles as an in-page self-test.
  section.append(renderKatPanel());

  const checkCard = el('div', { class: 'panel-card checksum-card' });
  const checkPara = el('p', {});
  checkPara.append(
    document.createTextNode(
      'Below is the address derived from private key = 1 (a textbook constant — do not fund it). The ',
    ),
    term('Base58Check'),
    document.createTextNode(' tail on the P2PKH and the '),
    term('Bech32'),
    document.createTextNode(' '),
    term('polymod'),
    document.createTextNode(
      " on the P2WPKH are exactly what a wallet's 'invalid address' error checks before letting you send.",
    ),
  );
  checkCard.append(el('h3', { class: 'card-title', text: 'Checksum in action' }), checkPara);
  const referenceBundle = deriveAddress(
    (() => {
      const k = new Uint8Array(32);
      k[31] = 1;
      return k;
    })(),
  );
  const refDl = el('dl', { class: 'derived-bundle' });
  refDl.append(
    copyRow('Reference P2PKH (privkey = 1)', referenceBundle.p2pkh),
    copyRow('Reference P2WPKH (privkey = 1)', referenceBundle.p2wpkh),
    copyRow('Pubkey HASH160', referenceBundle.hash160Hex),
  );
  checkCard.append(refDl);
  section.append(checkCard);
  return section;
}

// =====================================================================
// Stay safe
// =====================================================================
function renderSafety(): HTMLElement {
  const section = el('section', { class: 'lab-section', 'aria-labelledby': 'safety-h2' });
  section.append(
    el('div', { class: 'section-heading-row' }, [
      el('h2', { id: 'safety-h2', text: 'Stay safe' }),
      el('span', { class: 'section-kicker', text: 'self-custody · cold storage · phishing' }),
    ]),
    el('p', {
      text:
        'Bitcoin gives you direct ownership; it also gives you direct responsibility. These are the rules every long-term holder learns, often by losing something the first time.',
    }),
  );
  const grid = el('div', { class: 'reuse-grid' });
  for (const c of SAFETY) {
    const card = el('div', { class: 'panel-card safety-card' });
    card.append(el('h3', { class: 'card-title', text: c.title }), el('p', { text: c.body }));
    grid.append(card);
  }
  section.append(grid);
  return section;
}

// =====================================================================
// Footer
// =====================================================================
function renderFooter(): HTMLElement {
  const footer = el('footer', {
    class: 'scripture-footer',
    role: 'contentinfo',
    'aria-label': 'Scripture',
  });
  footer.append(
    el('p', {
      class: 'footer-links',
      html:
        'Sources: <a href="https://www.secg.org/sec2-v2.pdf">SEC 2 v2.0 §2.4 (curve parameters)</a> · ' +
        '<a href="https://bips.dev/340/">BIP 340 (Schnorr)</a> · <a href="https://bips.dev/341/">BIP 341 (Taproot)</a>. ' +
        'Secondary reading: <a href="https://ashutoshkumars1ngh.medium.com/explaining-secp256k1-vs-p-256-secp256r1-7de00ce834a9">Ashutoshkumarsingh, Explaining secp256k1 vs P-256 (25 January 2026)</a>; its deployment advice predates the December policy changes.',
    }),
    el('p', {
      class: 'footer-links',
      html:
        'Related demos: ' +
        '<a href="https://systemslibrarian.github.io/crypto-lab-ecdsa-forge/" target="_blank" rel="noopener noreferrer">secp256k1 ECDSA signing and nonce-reuse failures, the curve that spends Bitcoin</a> · ' +
        '<a href="https://systemslibrarian.github.io/crypto-lab-merkle-vault/" target="_blank" rel="noopener noreferrer">SHA-256 Merkle trees and inclusion proofs</a> · ' +
        '<a href="https://systemslibrarian.github.io/crypto-lab-hash-zoo/" target="_blank" rel="noopener noreferrer">the hash families behind addresses and checksums</a> · ' +
        '<a href="https://systemslibrarian.github.io/crypto-lab-babel-hash/" target="_blank" rel="noopener noreferrer">SHA-256, SHA3-256, and BLAKE3 with HMAC</a> · ' +
        '<a href="https://systemslibrarian.github.io/crypto-lab-curve-lens/" target="_blank" rel="noopener noreferrer">elliptic-curve fundamentals (Curve25519, P-256, ECDH)</a>',
    }),
    el('p', { text: SCRIPTURE_TEXT }),
    el('cite', { text: `— ${SCRIPTURE_CITATION}` }),
  );
  return footer;
}

// =====================================================================
// mountApp
// =====================================================================
export function mountApp(root: HTMLDivElement): void {
  root.replaceChildren();
  root.append(renderHero());
  const main = el('main', { id: 'main-content', role: 'main', tabindex: '-1' });
  main.append(renderKeyToAddress(), renderSeedSection(), renderConcepts(), renderSafety());
  root.append(main);

  // Shared announcer for all aria-live messages issued via announce().
  announceTarget = el('div', {
    class: 'visually-hidden',
    role: 'status',
    'aria-live': 'polite',
    'aria-atomic': 'true',
  });
  root.append(announceTarget);

  root.append(renderFooter());
}

export { hexToBytes };
