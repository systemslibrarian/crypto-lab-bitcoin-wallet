// engine.ts — real Bitcoin wallet mechanics, built on the @noble libraries
// (see README for the audit status of the locked versions).
// Covers: secp256k1 key -> public key -> address (P2PKH Base58Check & P2WPKH
// Bech32), BIP-39 mnemonic -> seed, and BIP-32 HD key derivation.
// Verified against the official BIP-39 / BIP-32 test vectors.
//
// This is mainnet-style derivation for EDUCATION. Do not use generated keys to
// hold real funds — entropy and storage here are for learning only.

import * as secp from '@noble/secp256k1';
import { sha256 } from '@noble/hashes/sha2.js';
import { ripemd160 } from '@noble/hashes/legacy.js';
import { hmac } from '@noble/hashes/hmac.js';
import { pbkdf2 } from '@noble/hashes/pbkdf2.js';
import { WORDLIST as OFFICIAL_BIP39_ENGLISH } from './wordlist';

Object.freeze(OFFICIAL_BIP39_ENGLISH);

// ---- helpers ----
export function bytesToHex(b: Uint8Array): string {
    return Array.from(b).map((x) => x.toString(16).padStart(2, '0')).join('');
}
export function hexToBytes(h: string): Uint8Array {
    const out = new Uint8Array(h.length / 2);
    for (let i = 0; i < out.length; i++) out[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
    return out;
}
function concat(...a: Uint8Array[]): Uint8Array {
    const n = a.reduce((s, x) => s + x.length, 0);
    const out = new Uint8Array(n);
    let o = 0;
    for (const x of a) {
        out.set(x, o);
        o += x.length;
    }
    return out;
}
export function hash160(b: Uint8Array): Uint8Array {
    return ripemd160(sha256(b));
}
/** The intermediate SHA-256 digest inside HASH160 = RIPEMD-160(SHA-256(x)).
 *  Exposed so the UI can show BOTH stages of the double hash, not just the
 *  20-byte result. */
export function sha256Once(b: Uint8Array): Uint8Array {
    return sha256(b);
}
function dsha256(b: Uint8Array): Uint8Array {
    return sha256(sha256(b));
}

// ---- Base58Check ----
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58encode(bytes: Uint8Array): string {
    let zeros = 0;
    while (zeros < bytes.length && bytes[zeros] === 0) zeros++;
    const digits: number[] = [];
    for (let i = zeros; i < bytes.length; i++) {
        let carry = bytes[i];
        for (let j = 0; j < digits.length; j++) {
            carry += digits[j] << 8;
            digits[j] = carry % 58;
            carry = (carry / 58) | 0;
        }
        while (carry > 0) {
            digits.push(carry % 58);
            carry = (carry / 58) | 0;
        }
    }
    let str = '1'.repeat(zeros);
    for (let i = digits.length - 1; i >= 0; i--) str += B58[digits[i]];
    return str;
}
export function base58check(payload: Uint8Array): string {
    const checksum = dsha256(payload).slice(0, 4);
    return base58encode(concat(payload, checksum));
}

// ---- Bech32 (BIP-173) for native segwit P2WPKH ----
const BECH = 'qpzry9x8gf2tvdw0s3jn54khce6mua7l';
function bech32Polymod(values: number[]): number {
    const GEN = [0x3b6a57b2, 0x26508e6d, 0x1ea119fa, 0x3d4233dd, 0x2a1462b3];
    let chk = 1;
    for (const v of values) {
        const b = chk >> 25;
        chk = ((chk & 0x1ffffff) << 5) ^ v;
        for (let i = 0; i < 5; i++) if ((b >> i) & 1) chk ^= GEN[i];
    }
    return chk;
}
function bech32HrpExpand(hrp: string): number[] {
    const out: number[] = [];
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) >> 5);
    out.push(0);
    for (let i = 0; i < hrp.length; i++) out.push(hrp.charCodeAt(i) & 31);
    return out;
}
function bech32Checksum(hrp: string, data: number[]): number[] {
    const values = bech32HrpExpand(hrp).concat(data).concat([0, 0, 0, 0, 0, 0]);
    const mod = bech32Polymod(values) ^ 1;
    const out: number[] = [];
    for (let i = 0; i < 6; i++) out.push((mod >> (5 * (5 - i))) & 31);
    return out;
}
function convertBits(data: Uint8Array, from: number, to: number, pad: boolean): number[] {
    let acc = 0,
        bits = 0;
    const ret: number[] = [];
    const maxv = (1 << to) - 1;
    for (const value of data) {
        acc = (acc << from) | value;
        bits += from;
        while (bits >= to) {
            bits -= to;
            ret.push((acc >> bits) & maxv);
        }
    }
    if (pad && bits > 0) ret.push((acc << (to - bits)) & maxv);
    return ret;
}
export function bech32Address(witnessProgram: Uint8Array, hrp = 'bc', version = 0): string {
    // This encoder computes the ORIGINAL Bech32 checksum (constant 1), which
    // BIP-350 makes wrong for witness versions 1-16 — those require Bech32m
    // (constant 0x2bc830a3). Accepting `version` silently would produce a
    // syntactically plausible address that every conforming decoder rejects,
    // so refuse anything but v0, and hold v0 programs to the BIP-141 lengths
    // (20 bytes P2WPKH, 32 bytes P2WSH).
    if (version !== 0) {
        throw new Error(
            `witness version ${version} requires Bech32m (BIP-350); this encoder implements only the ` +
            'original Bech32 checksum, which is valid solely for witness version 0',
        );
    }
    if (witnessProgram.length !== 20 && witnessProgram.length !== 32) {
        throw new Error(
            `invalid witness-v0 program length ${witnessProgram.length} — must be 20 (P2WPKH) or 32 (P2WSH)`,
        );
    }
    const data = [version].concat(convertBits(witnessProgram, 8, 5, true));
    const checksum = bech32Checksum(hrp, data);
    const combined = data.concat(checksum);
    let out = hrp + '1';
    for (const d of combined) out += BECH[d];
    return out;
}

// ---- key -> address pipeline ----
export interface AddressBundle {
    privKeyHex: string;
    wif: string; // wallet import format (compressed)
    pubKeyHex: string; // compressed public key
    hash160Hex: string;
    p2pkh: string; // 1... Base58Check
    p2wpkh: string; // bc1... Bech32
}

export function privToWif(priv: Uint8Array, compressed = true): string {
    // mainnet WIF: 0x80 || key || (0x01 if compressed)
    const payload = compressed ? concat(new Uint8Array([0x80]), priv, new Uint8Array([0x01])) : concat(new Uint8Array([0x80]), priv);
    return base58check(payload);
}

export function deriveAddress(priv: Uint8Array): AddressBundle {
    const pub = secp.getPublicKey(priv, true); // compressed
    const h160 = hash160(pub);
    // P2PKH: version 0x00 || hash160
    const p2pkh = base58check(concat(new Uint8Array([0x00]), h160));
    // P2WPKH: bech32 of the hash160 witness program, version 0
    const p2wpkh = bech32Address(h160, 'bc', 0);
    return {
        privKeyHex: bytesToHex(priv),
        wif: privToWif(priv, true),
        pubKeyHex: bytesToHex(pub),
        hash160Hex: bytesToHex(h160),
        p2pkh,
        p2wpkh,
    };
}

export function randomPrivateKey(): Uint8Array {
    return secp.utils.randomSecretKey();
}

// ---- BIP-39 mnemonic -> seed ----
// Full wordlist is large; for the demo the UI can ship the official 2048-word
// list. The engine validates a mnemonic's checksum and derives the seed.
export function mnemonicToSeed(mnemonic: string, passphrase = ''): Uint8Array {
    const mnemonicBytes = new TextEncoder().encode(mnemonic.normalize('NFKD'));
    const salt = new TextEncoder().encode(('mnemonic' + passphrase).normalize('NFKD'));
    // BIP-39: PBKDF2-HMAC-SHA512, 2048 iterations, 64-byte output
    return pbkdf2(sha512Hash, mnemonicBytes, salt, { c: 2048, dkLen: 64 });
}

// import sha512 lazily to keep the import list tidy
import { sha512 } from '@noble/hashes/sha2.js';
const sha512Hash = sha512;

const BIP39_ENTROPY_BYTES = new Set([16, 20, 24, 28, 32]);
const BIP39_ENGLISH_SHA256 = '187db04a869dd9bc7be80d21a86497d692c0db6abd3aa8cb6be5d618ff757fae';

/** Pin the exact official English vocabulary, not merely any 2,048 strings. */
export function isBip39EnglishWordlist(wordlist: readonly string[]): boolean {
    if (wordlist === OFFICIAL_BIP39_ENGLISH) return true;
    if (wordlist.length !== 2048 || new Set(wordlist).size !== 2048) return false;
    const encoded = new TextEncoder().encode(wordlist.join('\n'));
    return bytesToHex(sha256(encoded)) === BIP39_ENGLISH_SHA256;
}

// entropy -> mnemonic (BIP-39). entropy length must be 16/20/24/28/32 bytes.
export function entropyToMnemonic(entropy: Uint8Array, wordlist: string[]): string {
    if (!BIP39_ENTROPY_BYTES.has(entropy.length)) {
        throw new Error('BIP-39 entropy must be exactly 16, 20, 24, 28 or 32 bytes.');
    }
    if (!isBip39EnglishWordlist(wordlist)) {
        throw new Error('BIP-39 English encoding requires the exact official 2,048-word vocabulary.');
    }
    const ENT = entropy.length * 8;
    const CS = ENT / 32;
    const checksum = sha256(entropy);
    // build a bit string of entropy + checksum bits
    let bits = '';
    for (const b of entropy) bits += b.toString(2).padStart(8, '0');
    let csBits = '';
    for (const b of checksum) csBits += b.toString(2).padStart(8, '0');
    bits += csBits.slice(0, CS);
    const words: string[] = [];
    for (let i = 0; i < bits.length; i += 11) {
        const idx = parseInt(bits.slice(i, i + 11), 2);
        words.push(wordlist[idx]);
    }
    return words.join(' ');
}

export function validateMnemonic(mnemonic: string, wordlist: string[]): boolean {
    if (!isBip39EnglishWordlist(wordlist)) return false;
    const words = mnemonic.trim().split(/\s+/);
    if (![12, 15, 18, 21, 24].includes(words.length)) return false;
    let bits = '';
    for (const w of words) {
        const idx = wordlist.indexOf(w);
        if (idx < 0) return false;
        bits += idx.toString(2).padStart(11, '0');
    }
    const ENT = (bits.length * 32) / 33;
    const CS = bits.length - ENT;
    const entropyBits = bits.slice(0, ENT);
    const checksumBits = bits.slice(ENT);
    const entropy = new Uint8Array(ENT / 8);
    for (let i = 0; i < entropy.length; i++) entropy[i] = parseInt(entropyBits.slice(i * 8, i * 8 + 8), 2);
    const checksum = sha256(entropy);
    let csBits = '';
    for (const b of checksum) csBits += b.toString(2).padStart(8, '0');
    return csBits.slice(0, CS) === checksumBits;
}

// ---- BIP-32 HD derivation ----
const N = secp.Point.CURVE().n;

export interface HDKey {
    privateKey: Uint8Array;
    chainCode: Uint8Array;
    publicKey: Uint8Array;
    depth: number;
    index: number;
    /** HASH160(parent pubkey)[0:4]; 0 for the master key. */
    parentFingerprint?: number;
}

/** The HMAC-SHA512 used by the master-key step. Injectable ONLY so the test
 *  suite can force the two invalid branches BIP-32 defines, which are
 *  unreachable with the real HMAC (probability ~2^-127). */
export type MasterHmac = (key: Uint8Array, data: Uint8Array) => Uint8Array;
const realMasterHmac: MasterHmac = (key, data) => hmac(sha512Hash, key, data);

export function masterKeyFromSeed(seed: Uint8Array, hmac512: MasterHmac = realMasterHmac): HDKey {
    const I = hmac512(new TextEncoder().encode('Bitcoin seed'), seed);
    const IL = I.slice(0, 32);
    const IR = I.slice(32);
    // BIP-32: "In case parse256(IL) is 0 or >= n, the master key is invalid."
    // This used to be left to @noble's key check, which throws a generic
    // "invalid private key" — the same message a caller gets for any bad key,
    // naming neither the standard nor the remedy. The spec's remedy is not to
    // adjust the seed: it is to obtain new seed material.
    const ilNum = beToBig(IL);
    if (ilNum === 0n || ilNum >= N) {
        throw new Error(
            'invalid BIP-32 master key: parse256(IL) is 0 or >= the secp256k1 group order. ' +
            'The seed must be replaced with fresh material — it cannot be adjusted.',
        );
    }
    return { privateKey: IL, chainCode: IR, publicKey: secp.getPublicKey(IL, true), depth: 0, index: 0, parentFingerprint: 0 };
}

// ---- BIP-32 extended key serialization (xprv / xpub, mainnet) ----
// These let the derivation be checked byte-for-byte against the official
// BIP-32 test vectors, which are stated as Base58Check-encoded extended keys.
const XPRV_VERSION = 0x0488ade4;
const XPUB_VERSION = 0x0488b21e;

function ser32u(i: number): Uint8Array {
    return ser32(i >>> 0);
}

/** HASH160(pubkey)[0:4] — the parent fingerprint used in extended keys. */
export function keyFingerprint(publicKey: Uint8Array): number {
    const h = hash160(publicKey);
    return ((h[0] << 24) | (h[1] << 16) | (h[2] << 8) | h[3]) >>> 0;
}

/**
 * Extended-key fields are fixed width: depth is one byte, the child index is
 * four. `depth & 0xff` silently wrapped a depth of 256 back to 0, serialising a
 * key that claims to be the master. A path deep enough to reach that is absurd
 * but reachable — the path box takes free text — and silent truncation is the
 * wrong answer to it either way.
 */
function assertSerializable(key: HDKey): void {
    if (!Number.isInteger(key.depth) || key.depth < 0 || key.depth > 255) {
        throw new Error(`cannot serialize an extended key at depth ${key.depth} — the depth field is one byte (0-255)`);
    }
    if (!Number.isInteger(key.index) || key.index < 0 || key.index > 0xffffffff) {
        throw new Error(`cannot serialize an extended key with child index ${key.index} — the index field is a uint32`);
    }
    if (key.chainCode.length !== 32) {
        throw new Error(`cannot serialize an extended key with a ${key.chainCode.length}-byte chain code — it must be 32`);
    }
}

export function serializeXprv(key: HDKey): string {
    assertSerializable(key);
    if (key.privateKey.length !== 32) {
        throw new Error(`cannot serialize an xprv with a ${key.privateKey.length}-byte private key — it must be 32`);
    }
    const payload = concat(
        ser32u(XPRV_VERSION),
        new Uint8Array([key.depth]),
        ser32u(key.parentFingerprint ?? 0),
        ser32u(key.index),
        key.chainCode,
        concat(new Uint8Array([0]), key.privateKey),
    );
    return base58check(payload);
}

export function serializeXpub(key: HDKey): string {
    assertSerializable(key);
    if (key.publicKey.length !== 33) {
        throw new Error(`cannot serialize an xpub with a ${key.publicKey.length}-byte public key — it must be 33 (compressed)`);
    }
    const payload = concat(
        ser32u(XPUB_VERSION),
        new Uint8Array([key.depth]),
        ser32u(key.parentFingerprint ?? 0),
        ser32u(key.index),
        key.chainCode,
        key.publicKey,
    );
    return base58check(payload);
}

const HARDENED = 0x80000000;

function ser32(i: number): Uint8Array {
    const b = new Uint8Array(4);
    b[0] = (i >>> 24) & 0xff;
    b[1] = (i >>> 16) & 0xff;
    b[2] = (i >>> 8) & 0xff;
    b[3] = i & 0xff;
    return b;
}

function beToBig(a: Uint8Array): bigint {
    return BigInt('0x' + bytesToHex(a));
}
function bigToBe32(x: bigint): Uint8Array {
    return hexToBytes(x.toString(16).padStart(64, '0'));
}

/** The HMAC-SHA512 used by CKDpriv. Injectable ONLY so the test suite can force
 *  the two invalid-index branches below, which are unreachable with the real
 *  HMAC (they occur with probability ~2^-127 per derivation). Production callers
 *  never pass this argument. */
export type CkdHmac = (chainCode: Uint8Array, data: Uint8Array) => Uint8Array;
const realCkdHmac: CkdHmac = (chainCode, data) => hmac(sha512Hash, chainCode, data);

export function deriveChild(parent: HDKey, index: number, hmac512: CkdHmac = realCkdHmac): HDKey {
    // A child index is a uint32. Without this guard a NaN index (the value
    // parseInt returns for a garbage path segment) sails through: NaN >= HARDENED
    // is false, ser32(NaN) serializes as 0x00000000, and the caller silently
    // gets the index-0 child back as if nothing were wrong.
    if (!Number.isInteger(index) || index < 0 || index > 0xffffffff) {
        throw new Error(`invalid child index ${index} — must be an integer in [0, 2^32)`);
    }
    const hardened = index >= HARDENED;
    // BIP-32 CKDpriv: on a rare invalid case (parse256(IL) >= n, or the resulting
    // child private key == 0) the spec says the index is invalid and derivation
    // must proceed with the *next* index. We loop rather than recurse so the
    // final `index` we report is the one actually used.
    //
    // The retry has to stay inside the domain it started in. `hardened` is fixed
    // from the ORIGINAL index, so an unbounded `i++` had two boundary faults:
    // retrying past normal index 0x7fffffff produced 0x80000000, which ser32
    // serialises with the hardened bit set while the data construction stays
    // non-hardened — a child neither domain would reproduce; and retrying past
    // 0xffffffff produced 0x100000000, which ser32 truncates back to 0, silently
    // re-deriving the index-0 child. Both need the real HMAC to land on a
    // ~2^-127 value first, so neither is reachable in practice — but the loop
    // has no business permitting them, and the injectable HMAC below means a
    // test can reach them.
    const maxIndex = hardened ? 0xffffffff : 0x7fffffff;
    for (let i = index; ; i++) {
        if (i > maxIndex) {
            throw new Error(
                `no valid child index remains at or above ${index}: every candidate up to ` +
                `${maxIndex} (the top of the ${hardened ? 'hardened' : 'normal'} range) was invalid`,
            );
        }
        let data: Uint8Array;
        if (hardened) {
            data = concat(new Uint8Array([0]), parent.privateKey, ser32(i));
        } else {
            data = concat(parent.publicKey, ser32(i));
        }
        const I = hmac512(parent.chainCode, data);
        const IL = I.slice(0, 32);
        const IR = I.slice(32);
        const ilNum = beToBig(IL);
        // Invalid if parse256(IL) >= n → try the next index.
        if (ilNum >= N) continue;
        const childNum = (ilNum + beToBig(parent.privateKey)) % N;
        // Invalid if the child private key is 0 → try the next index.
        if (childNum === 0n) continue;
        const childPriv = bigToBe32(childNum);
        return {
            privateKey: childPriv,
            chainCode: IR,
            publicKey: secp.getPublicKey(childPriv, true),
            depth: parent.depth + 1,
            index: i,
            parentFingerprint: keyFingerprint(parent.publicKey),
        };
    }
}

// derive along a path like "m/44'/0'/0'/0/0"
//
// Every segment is validated before it is used. The old code ran each segment
// through parseInt and fed the result straight to deriveChild, so "m/abc/0"
// produced NaN, ser32(NaN) wrote four zero bytes, and the caller got the
// index-0 child back with no error at all — a wrong address reported as a
// successful derivation. Malformed paths now throw a message that names the
// offending segment.
export function derivePath(seed: Uint8Array, path: string): HDKey {
    let key = masterKeyFromSeed(seed);
    const trimmed = path.trim();
    if (trimmed !== 'm' && !trimmed.startsWith('m/')) {
        throw new Error(`path must start with "m", got "${path}"`);
    }
    const parts = trimmed.split('/').slice(1); // drop "m"
    for (const p of parts) {
        const hardened = p.endsWith("'") || p.endsWith('h');
        const digits = hardened ? p.slice(0, -1) : p;
        if (!/^\d+$/.test(digits)) {
            throw new Error(
                `invalid path segment "${p}" — expected a decimal index, optionally suffixed with ' or h`,
            );
        }
        const n = Number(digits);
        if (!Number.isSafeInteger(n) || n >= HARDENED) {
            throw new Error(`path segment "${p}" is out of range — the index must be below 2^31`);
        }
        key = deriveChild(key, n + (hardened ? HARDENED : 0));
    }
    return key;
}

export { secp };
