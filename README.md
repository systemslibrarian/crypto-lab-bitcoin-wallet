# crypto-lab-bitcoin-wallet

## What It Is

A working model of **Bitcoin wallet mechanics** — the chain that turns 32 random bytes into a spendable address, and 12 words into a hierarchical-deterministic wallet — using **real cryptography in the browser**. The page composes the [`@noble/secp256k1`](https://github.com/paulmillr/noble-secp256k1) and [`@noble/hashes`](https://github.com/paulmillr/noble-hashes) libraries to walk the full pipeline: secp256k1 private key → compressed public key → HASH160 (SHA-256 → RIPEMD-160) → P2PKH `1...` (Base58Check, version byte `0x00` — the original Bitcoin address format, which predates the BIP process; BIP-13 is the `3...` pay-to-script-hash format) and P2WPKH `bc1...` (Bech32, BIP-173); BIP-39 entropy → 12-word mnemonic with checksum → PBKDF2-HMAC-SHA512 seed; BIP-32 master key → hardened/normal child derivation along a path like `m/44'/0'/0'/0/0`. Its **Challenge** lets students write Python that keeps the first eleven words of a fresh phrase and finds a different last word that the checksum still accepts, then measures how often their program wins. The derivation logic is validated at boot and in CI against the official **BIP-32 Test Vector 1** — the boot self-test derives the mixed hardened/normal path `m/0'/1/2'/2/1000000000` from seed `000102…0f` and compares the serialized `xprv`/`xpub` byte-for-byte to the published extended keys — the **BIP-39** test phrase (`abandon × 11, about` with passphrase `TREZOR` → seed prefix `c55257c360c07c72`), and the textbook privkey = 1 P2PKH address `1BgGZ9tcN4rm9KBzDn7KprQz87SZ26SAMH`. A Vitest suite (`npm test`) asserts all of these as known-answer tests, including both official BIP-39 Trezor vectors, the BIP-173 Bech32 example, and the BIP-32 CKDpriv edge-case contract — `deriveChild` takes an injectable HMAC solely so the test can force `parse256(IL) >= n` and `k_i = 0` and assert that derivation advances to the next index, since with the real HMAC those branches occur with probability about 2<sup>-127</sup>. The in-repo QR encoder has its own suite: the module bitmaps for fixed addresses are pinned to digests taken from an independent reference encoder, and a spec-side reader decodes each generated symbol back to the original string. This is mainnet-style derivation **for education only** — do not hold real funds on any key generated here.

The lockfile selects `@noble/secp256k1` 3.2.0 and `@noble/hashes` 2.4.0. The secp256k1 publisher [states that the current rewrite has not been independently audited](https://github.com/paulmillr/noble-secp256k1/blob/04c95fb63085e862a14616ce5b86549fea56191c/README.md#security); its v1 audit (Cure53, April 2021) does not establish an audit of this locked version. The hashes audit (Cure53, January 2022) was carried out at version 1.0.0, not at the locked 2.4.0.


## When to Use It

- **Understanding what a Bitcoin address actually is** — show the secp256k1 → HASH160 → Base58Check / Bech32 chain step by step, instead of treating an address as opaque.
- **Teaching seed phrases honestly** — make BIP-39 visible: the bit-strip slices 132 bits into twelve 11-bit bands and lights up the word each band indexes, so 16 random bytes become 12 words with 4 SHA-256 checksum bits sharing the final band, and PBKDF2 stretches the phrase into the seed the wallet derives from. The lab is explicit about what those 4 bits can and cannot do: measured with its own engine over 982,560 single-word substitutions on 40 random phrases, 61,141 (6.22%, about 1 in 16) still validate — and a **Find a change the checksum misses** control produces one on demand.
- **Demonstrating HD wallets and derivation paths** — change the index of `m/44'/0'/0'/0/0` and watch one seed produce successive receive addresses; bumping the last segment is how an HD wallet hands out its address book. The lab derives from the BIP-44 legacy subtree only, and says so beside the address table: real wallets separate output types into `44'`/`49'`/`84'`/`86'` purpose subtrees so recovery software knows which type to scan, and a `bc1q…` derived under `44'` is a valid address a restored wallet would very likely never look for.
- **Seeing what a checksum can detect** — the lesson shows both an invalid BIP-39 phrase and a changed phrase that still passes. A passing checksum means the string satisfies its format’s consistency check. Some mistakes can produce another valid string. Confirm the intended destination through a separate trusted channel. See [BIP 39](https://bips.dev/39/) for mnemonic checksums and [BIP 173](https://bips.dev/173/) for Bech32 error detection.
- **Do NOT use this for real funds.** A browser tab is not a secure place to generate or hold money. Use a hardware wallet (Ledger, Trezor, Coldcard) or audited wallet software for anything you cannot afford to lose. Never paste a phrase that controls real Bitcoin into any web page — including this one.

## Live Demo

**[systemslibrarian.github.io/crypto-lab-bitcoin-wallet](https://systemslibrarian.github.io/crypto-lab-bitcoin-wallet/)**

The page has two interactive flows. **Generate key** makes a fresh secp256k1 private key, then walks the five-stage pipeline — private key (hex + WIF), compressed public key, HASH160, P2PKH `1...`, and P2WPKH `bc1...` — every transform shown with its real bytes. **Generate mnemonic** produces 16 bytes of entropy via `crypto.getRandomValues`, encodes them as a 12-word BIP-39 phrase, stretches the phrase with PBKDF2-HMAC-SHA512 into a 64-byte seed, and derives the BIP-32 master key. A **validate-mnemonic** input runs the checksum check on any pasted phrase (pass / fail badge — do not paste a real wallet phrase). A **path** field (default `m/44'/0'/0'/0/0`) plus a **receive index** spinner walk the BIP-32 derivation to a real address; bumping the index produces the next address from the same seed, which is what a wallet does every time you click "new address". The page is dark by default with a top-right `🌙/☀️` toggle that persists across visits.

The exhibits, in page order and under the numbers of the exhibit strip, are:

1. **Key → Address** — the five real transforms (private key + WIF, compressed public key, HASH160, P2PKH, P2WPKH) each shown with its own bytes and a copy button, plus scannable QR codes for both addresses.
2. **Watch the bytes flow** — an animated byte-flow diagram that, on Generate, carries the real public-key bytes into a SHA-256 box, then into a RIPEMD-160 box producing the 20-byte HASH160, then splits that one fingerprint into two encoders — Base58Check (`1...`) and Bech32 (`bc1...`) — so you *see* both address types commit to the same fingerprint rather than reading it asserted.
3. **Seed phrase → HD wallet** — mnemonic → PBKDF2 seed → BIP-32 master key, a **Walk a derivation path** control (with a note that the leaf is an ordinary private key fed into the same Key → Address pipeline), a **Test yourself** memorize drill, and the first five receive addresses from one seed.
4. **BIP-44 path breakdown** — `m/44'/0'/0'/0/0` rendered as labeled nodes (Purpose / Coin / Account / Change / Index), each captioned with what the number means and why it is hardened.
5. **Bits → words: the BIP-39 encoder** — the 128 entropy bits + 4 checksum bits rendered as 132 colored bit-cells grouped into twelve 11-bit bands, each band's integer value indexing a word. Click any entropy bit to flip it and watch the affected word *and* the checksum band change; a one-click **Mangle the last word** button breaks the checksum on purpose and flips the badge to invalid, and its counterweight **Find a change the checksum misses** changes one word in a way the 4 bits do not detect — the badge and the validator both still say valid, and the note reports how many of the 128 single-bit changes to that phrase are invisible (typically about 8).
6. **Understand it** — the vocabulary of wallet software, and **Verified against the official spec**, a panel that recomputes the published BIP-32/BIP-39 constants (privkey = 1 P2PKH, the full 64-byte TREZOR seed, BIP-32 Test Vector 1 `xprv` **and** `xpub`) live in the browser and compares each whole value — the display truncates, the badge does not — showing a green match only on an exact hit, plus an inline glossary for spike terms (SegWit, witness version, Base58Check, Bech32, polymod, WIF).
7. **Stay safe** — the rules of self-custody: do not fund keys made here, never enter a real phrase into a website, every layer below the words can spend, and verify the intended address or phrase.
8. **Challenge** — write `build_input()` in Python: read a fresh public phrase and the official word list, and return the phrase with a different last word that the checksum still accepts. The worked solution, which tries every last word, wins every game; a random different last word wins with probability `127/2047`.

After the exhibits, **Further reading** lists the eight source records supporting the deterministic-wallet, BIP-32 leakage, BIP-39 checksum, and threshold-authorization boundaries, and the weak-key, hardware side-channel and wallet-phishing attacks behind the safety advice, with verified DOI or official ePrint links.

## Challenge: change the last word and keep the checksum valid

- **What your program gets.** `def build_input() -> bytes:` may call `oracle.info(None)` once per game. It returns `original_phrase` (twelve words made from 128 fresh random bits) and `wordlist` (the official 2,048 English words). Nothing in the game is secret.
- **What it returns.** The new phrase as UTF-8 bytes, 1 to 256 bytes long: exactly twelve words from the list, with one space between words.
- **How a game is won.** All three rules must hold: the first eleven words are unchanged, the last word is different, and the lab's BIP-39 checksum check (`validateMnemonic`) accepts the phrase. A second `info` call, another argument, or an answer that is not bytes, has the wrong length (1 to 256 bytes) or is not UTF-8 ends the batch as an error.
- **Predicted results.** With the first eleven words fixed, exactly 128 last words pass (one for each value of the last 7 entropy bits), so the worked solution wins every game, a random different last word wins 127 times out of 2,047 (about 6.2%), and the unchanged starter never wins.
- **The kit.** `python/` (also downloadable from the panel) runs the same game on your own computer with the same rules and messages. As on the page, your program runs in a separate Python process and reaches the game only through `oracle.info`: `python3 run_game.py solutions/checksum_alternate.py --trials 20`.

## What Can Go Wrong

- **A browser is not a vault:** keys generated in a web tab can be exposed by malicious extensions, cross-site scripting, swap files, or clipboard sniffers — never put real funds behind a browser-generated key.
- **Weak entropy:** a seed is only as strong as its randomness; a broken or backdoored RNG produces guessable keys and predictable addresses.
- **Seed-phrase phishing:** anyone who learns your mnemonic controls the funds, and fake "validate your phrase" prompts are a common theft vector.
- **No passphrase = single factor:** a BIP-39 seed with no extra passphrase rests entirely on the secrecy of the words themselves. A wrong passphrase does not fail a checksum either — it silently derives a different, perfectly valid wallet.
- **Every layer below the words can spend:** entropy → words (+ passphrase) → 64-byte seed → BIP-32 master key → child keys. A leaked child private key spends that address's coins without revealing the words, and an `xprv` spends everything under it — "only the seed can spend" is not true, which is why the page prints a child private key and WIF where you can see it.
- **An xpub plus one normal child private key can expose its parent:** the xpub supplies the parent public key and chain code, so the public non-hardened offset can be subtracted from the child private key. Hardened derivation prevents this particular parent-recovery relation.
- **HD derivation is not multisignature or threshold signing:** BIP-32 makes many ordinary keys from one root. Distributing signing authority requires a separate protocol and introduces quorum-availability assumptions.
- **Address reuse leaks privacy:** reusing one address links transactions on a public ledger; HD wallets exist precisely so each receive can use a fresh address.

## Real-World Usage

- BIP-32 and BIP-39 are widely used across hardware and software wallets, while BIP-44, BIP-49, BIP-84 and BIP-86 define the common account paths for particular coins and Bitcoin output types. Practice varies: Electrum generates its own seed-version phrases by default (it can import BIP-39 ones), and MetaMask uses BIP-39-style phrases with BIP-44-family paths for Ethereum, not Bitcoin.
- Bech32 (BIP-173) encodes the native SegWit `bc1...` addresses used across the Bitcoin network.
- secp256k1 is the signing curve for both Bitcoin and Ethereum transactions.
- BIP-39 mnemonics are the common backup format users write down to recover a wallet across devices.

## How to Run Locally

CI uses Node24 and `npm ci` with the paired Noble secp256k1 v3/hashes v2 graph. Official BIP-32/BIP-39 and address known answers, derivation edge cases and independent QR checks remain the correctness gates; library migration does not extend the supported address or wallet-security claims.

```bash
git clone https://github.com/systemslibrarian/crypto-lab-bitcoin-wallet
cd crypto-lab-bitcoin-wallet
npm install
npm run dev
```

No environment variables, no API keys, no servers — everything runs client-side. The initial build bundles `@noble/secp256k1`, `@noble/hashes`, and the in-repo BIP-39 wordlist + QR-code encoder. The pinned Python runtime is self-hosted under this lab's Pages base path and is fetched only after the first Challenge Run; there is no runtime CDN, remote service, or telemetry. Additional scripts: `npm test` (Vitest known-answer + property tests for the crypto, reading data, and Challenge contract, then the Python kit's tests), `npm run build` (tsc + production build to `dist/`), `npm run preview` (serve the built `dist/` locally), `npm run test:e2e` (functional claims plus the production axe gate), `npm run test:claims`, `npm run test:a11y`, and `npm run test:legacy-e2e`. The downloadable `python/` kit mirrors the browser game with no third-party dependency: `python3 run_game.py solutions/checksum_alternate.py --trials 20` runs the known solution, and `python3 -m unittest discover -s tests -v` checks its fixture, the exact word list, each win rule on its own, the limits, that the kit decides like the page, and that a program cannot reach or change the game from its own process. `npm run test:challenge-mutation` makes 13 deliberate mistakes in the game (each win rule, each limit, the fresh randomness, the parsing rules and what `info` discloses) and checks that a named unit test catches each one.

## Curve, address and signature references

**secp256k1 is the curve; ECDSA and Schnorr are signature schemes that use it.** The public point is `Q = d·G`. P2PKH and P2WPKH addresses hash and encode its public-key representation; they are not encrypted private keys. P-256 (secp256r1) uses different domain parameters and is not an interchangeable name for Bitcoin's curve. This lab derives P2PKH and P2WPKH addresses, not Taproot addresses or signed transactions.

- [SEC 2 v2.0, §2.4](https://www.secg.org/sec2-v2.pdf) — primary secp256k1 and secp256r1 parameter definitions.
- [BIP 340](https://bips.dev/340/) and [BIP 341](https://bips.dev/341/) — Schnorr signatures and Taproot, a distinct construction from the address pipeline shown here.
- [Ashutoshkumarsingh: Explaining secp256k1 vs P-256](https://ashutoshkumars1ngh.medium.com/explaining-secp256k1-vs-p-256-secp256r1-7de00ce834a9) (25 January 2026) — secondary comparison. Use the primary specifications for exact parameters; the article's deployment advice predates the December policy changes.

## Primary Sources

<!-- BEGIN GENERATED FURTHER READING -->

The research papers and specifications behind this lab: where each construction comes from, the attacks and analyses that test it, and the standards it follows. Each note says what that source adds to this lab.

- **Exhibits 1–2 — key and address pipeline, Safety boundaries.** Poulami Das, Sebastian Faust and Julian Loss, “A Formal Treatment of Deterministic Wallets,” Proceedings of the 2019 ACM SIGSAC Conference on Computer and Communications Security, 2019, pp. 651–668. [doi:10.1145/3319535.3354236](https://doi.org/10.1145/3319535.3354236). Exhibits 1–2 — key and address pipeline: The security model separates deterministic derivation, signing correctness, unlinkability and compromise boundaries. Safety boundaries: The compromise experiments distinguish fresh-address hygiene from protection after secret-key leakage.
- **Exhibits 3–5 — BIP-39 and HD wallet.** Poulami Das, Andreas Erwig, Sebastian Faust, Julian Loss and Siavash Riahi, “The Exact Security of BIP32 Wallets,” Proceedings of the 2021 ACM SIGSAC Conference on Computer and Communications Security, 2021, pp. 1020–1042. [doi:10.1145/3460120.3484807](https://doi.org/10.1145/3460120.3484807). Exhibits 3–5 — BIP-39 and HD wallet: The normal and hardened derivation analyses delimit what the BIP-32 path walkthrough does and does not establish.
- **Exhibit 6 — wallet concepts.** Gus Gutoski and Douglas Stebila, “Hierarchical Deterministic Bitcoin Wallets that Tolerate Key Leakage,” Lecture Notes in Computer Science, 2015, pp. 497–504. [doi:10.1007/978-3-662-47854-7_31](https://doi.org/10.1007/978-3-662-47854-7_31). Exhibit 6 — wallet concepts: The non-hardened relation shows how an xpub plus one matching child private key exposes its parent branch.
- **Exhibits 3–5 — BIP-39 and HD wallet, Challenge.** Jeroen van de Graaf and Renato Schiavinato Lopez, “DuraShare: BIP39-native secret sharing with full manual fallback,” IACR Cryptology ePrint Archive, Report 2026/2300, 2026. [Official source (no DOI)](https://eprint.iacr.org/2026/2300). Exhibits 3–5 — BIP-39 and HD wallet: The BIP-39 encoding discussion identifies the permitted entropy/checksum structure and treats the checksum as error detection rather than authentication. Challenge: It describes how BIP-39 turns 128 to 256 random bits into 12 to 24 words, each word standing for its number in a fixed list of 2,048 words.
- **Exhibit 6 — wallet concepts, Safety boundaries.** Rosario Gennaro, Steven Goldfeder and Arvind Narayanan, “Threshold-Optimal DSA/ECDSA Signatures and an Application to Bitcoin Wallet Security,” Lecture Notes in Computer Science, 2016, pp. 156–174. [doi:10.1007/978-3-319-39555-5_9](https://doi.org/10.1007/978-3-319-39555-5_9). Exhibit 6 — wallet concepts: The threshold protocol makes clear that deterministic derivation alone does not distribute signing authority. Safety boundaries: The wallet application discusses both compromise resistance and the availability cost of requiring a signing quorum.
- **Exhibits 1–2 — key and address pipeline, Safety boundaries.** Nicolas Courtois, Guangyan Song and Ryan Castellucci, “Speed Optimizations in Bitcoin Key Recovery Attacks,” Tatra Mountains Mathematical Publications, vol. 67, no. 1, 2016, pp. 55–68. [doi:10.1515/tmmp-2016-0030](https://doi.org/10.1515/tmmp-2016-0030). Exhibits 1–2 — key and address pipeline: It benchmarks implementations of secp256k1, the curve that turns the private key into the public key in Exhibit 1, and its own faster implementation scans the Bitcoin blockchain for weak keys faster than any earlier one. Safety boundaries: The brain-wallet passwords it cracked show that a key made from a password instead of fresh random bytes is not secure in practice, even for quite complex passwords.
- **Exhibits 3–5 — BIP-39 and HD wallet, Safety boundaries.** Jiwoo Baek, Daehyeon Bae, Gyusang Kim, Gilsang Ahn, Insup Lee, Sujin Park, Seokhie Hong and HeeSeok Kim, “MnemonicHack: Recovering the Master Seed from Bitcoin Hardware Wallets via Side-Channel Attacks,” Proceedings of the 2026 ACM SIGSAC Conference on Computer and Communications Security, 2026, pp. 1627–1639. [doi:10.1145/3830454.3832700](https://doi.org/10.1145/3830454.3832700). Exhibits 3–5 — BIP-39 and HD wallet: It shows that BIP-39's efficiency-oriented guidance for looking up words can lead to implementations whose execution varies with the secret word, and it recovers all 24 words of a Trezor One phrase from the electromagnetic leakage of the device's mnemonic integrity check, in most trials from a single trace. Safety boundaries: The hardware wallets this page recommends for real funds keep keys away from a compromised computer, but this attack needs only temporary physical access to the device and no change to its firmware.
- **Safety boundaries.** Hui Jiang, Zhenrui Zhang, Xiang Li, Yan Li, Anpeng Zhou, Chenghui Wu, Man Hou, Jia Zhang and Zongpeng Li, “CtPhishCapture: Uncovering Credential-Theft-Based Phishing Scams Targeting Cryptocurrency Wallets,” Proceedings 2026 Network and Distributed System Security Symposium, 2026. [doi:10.14722/ndss.2026.242854](https://doi.org/10.14722/ndss.2026.242854). Safety boundaries: It measures credential-theft phishing against cryptocurrency wallets, in which websites and applications that mimic real wallets get victims to enter their wallet credentials so that attackers can move their funds; in a six-month deployment its detector found 5,138 such websites and 10,612 such applications, the kind of theft behind this page's rule never to enter a real seed phrase into a website.

<!-- END GENERATED FURTHER READING -->

The list lives in `src/reading.json` and is written here and into the page by `npm run reading:write`; `docs/doi-verification.json` holds one bibliographic record per DOI.

## Related Demos

<!-- BEGIN GENERATED RELATED DEMOS -->

- [ECDSA Forge](https://systemslibrarian.github.io/crypto-lab-ecdsa-forge/)
- [Merkle Vault](https://systemslibrarian.github.io/crypto-lab-merkle-vault/)
- [Hash Zoo](https://systemslibrarian.github.io/crypto-lab-hash-zoo/)
- [Babel Hash](https://systemslibrarian.github.io/crypto-lab-babel-hash/)
- [Curve Lens](https://systemslibrarian.github.io/crypto-lab-curve-lens/)

<!-- END GENERATED RELATED DEMOS -->

---

*Part of the [Crypto Lab](https://crypto-lab.systemslibrarian.dev/) suite.*

*"So whether you eat or drink or whatever you do, do it all for the glory of God." — 1 Corinthians 10:31*
