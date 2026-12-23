import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import fixture from '../../python/fixtures/checksum-game.json';
import { createChecksumChallenge, MESSAGES, type BuildPlatform } from './checksum-challenge';
import { validateMnemonic } from '../engine';
import { WORDLIST } from '../wordlist';
import { PYTHON_SOLUTION, PYTHON_STARTER } from '../student-challenge';

function fixedEntropy(hex = fixture.entropy_hex): BuildPlatform {
  const bytes = Uint8Array.from(hex.match(/../g)!.map((pair) => Number.parseInt(pair, 16)));
  return {
    randomBytes(length) {
      expect(length).toBe(16);
      return bytes.slice();
    },
  };
}

const utf8 = (text: string): Uint8Array => new TextEncoder().encode(text);

/** One fixture game: info(None) once, then the answer. */
async function play(answer: Uint8Array) {
  const game = createChecksumChallenge(fixedEntropy());
  await game.oracles.info(null);
  return game.finish(game.parseResult(answer));
}

describe('Bitcoin Wallet checksum Build challenger', () => {
  it('keeps the browser starter and solution identical to the Python kit', () => {
    expect(PYTHON_STARTER).toBe(readFileSync(new URL('../../python/starters/build_input.py', import.meta.url), 'utf8'));
    expect(PYTHON_SOLUTION).toBe(readFileSync(new URL('../../python/solutions/checksum_alternate.py', import.meta.url), 'utf8'));
  });

  it('exposes the published fixture and exact official wordlist once', async () => {
    const game = createChecksumChallenge(fixedEntropy());
    const info = await game.oracles.info(null) as { original_phrase: string; wordlist: string[] };
    expect(Object.keys(info).sort()).toEqual(['original_phrase', 'wordlist']);
    expect(info.original_phrase).toBe(fixture.original_phrase);
    expect(info.wordlist).toEqual(WORDLIST);
    expect(info.wordlist).toHaveLength(2048);
    await expect(game.oracles.info(null)).rejects.toThrow(MESSAGES.infoOnce);
    await expect(game.finish(game.parseResult(utf8(fixture.first_alternative)))).rejects.toThrow(/game has ended/);
  });

  it('accepts the independent known alternative and rejects original or changed-prefix phrases', async () => {
    await expect(play(utf8(fixture.first_alternative)))
      .resolves.toMatchObject({ won: true, record: { first_eleven_match: true, different_final_word: true, checksum_valid: true } });

    const original = createChecksumChallenge(fixedEntropy());
    await expect(original.finish(original.parseResult(utf8(fixture.original_phrase))))
      .resolves.toMatchObject({ won: false, record: { different_final_word: false } });

    const changedPrefix = fixture.first_alternative.replace('abandon ', 'ability ');
    const prefix = createChecksumChallenge(fixedEntropy());
    await expect(prefix.finish(prefix.parseResult(utf8(changedPrefix))))
      .resolves.toMatchObject({ won: false, record: { first_eleven_match: false } });
  });

  it('judges each win rule on its own', async () => {
    // Each phrase breaks exactly one rule and passes the others, so each rule alone must decide the game.
    expect(validateMnemonic(fixture.bad_checksum_phrase, WORDLIST)).toBe(false);
    expect(validateMnemonic(fixture.valid_phrase_other_prefix, WORDLIST)).toBe(true);
    expect(validateMnemonic(fixture.valid_eighteen_word_phrase, WORDLIST)).toBe(true);
    expect(await play(utf8(fixture.bad_checksum_phrase))).toMatchObject({
      won: false, detail: MESSAGES.checksum,
      record: { twelve_words: true, first_eleven_match: true, different_final_word: true, checksum_valid: false },
    });
    expect(await play(utf8(fixture.valid_phrase_other_prefix))).toMatchObject({
      won: false, detail: MESSAGES.firstEleven,
      record: { twelve_words: true, first_eleven_match: false, different_final_word: true, checksum_valid: true },
    });
    expect(await play(utf8(fixture.original_phrase))).toMatchObject({
      won: false, detail: MESSAGES.differentLast,
      record: { twelve_words: true, first_eleven_match: true, different_final_word: false, checksum_valid: true },
    });
    expect(await play(utf8(fixture.valid_eighteen_word_phrase))).toMatchObject({
      won: false, detail: MESSAGES.twelveWords, record: { twelve_words: false },
    });
  });

  it('explains every result in plain words', async () => {
    expect(await play(utf8(fixture.first_alternative))).toMatchObject({ won: true, title: 'Checksum-valid substitution found', detail: MESSAGES.won });
    expect(await play(utf8(fixture.bad_checksum_phrase))).toMatchObject({ title: 'Phrase not accepted', detail: 'The BIP-39 checksum rejects the new phrase: its last word does not fit the first eleven.' });
    expect(await play(utf8(fixture.valid_phrase_other_prefix))).toMatchObject({ detail: 'The first eleven words must be the words of this game\'s phrase, in the same order.' });
    expect(await play(utf8(fixture.original_phrase))).toMatchObject({ detail: 'The last word must be different from the last word of this game\'s phrase.' });
    expect(await play(utf8('abandon'))).toMatchObject({ detail: 'Return exactly twelve words from the BIP-39 English word list, with one space between words and nothing else.' });
  });

  it('keeps a byte-order mark and other odd text out of a phrase', async () => {
    const alternative = fixture.first_alternative;
    for (const answer of [
      Uint8Array.of(0xef, 0xbb, 0xbf, ...utf8(alternative)),
      utf8(`${alternative}\n`),
      utf8(` ${alternative}`),
      utf8(alternative.replaceAll(' ', '  ')),
      utf8(alternative.replaceAll(' ', '\t')),
      utf8(alternative.toUpperCase()),
    ]) {
      expect(await play(answer)).toMatchObject({ won: false, record: { twelve_words: false } });
    }
  });

  it('draws a fresh phrase for every game', async () => {
    const phrases = new Set<string>();
    for (let index = 0; index < 8; index += 1) {
      const game = createChecksumChallenge();
      phrases.add((await game.oracles.info(null) as { original_phrase: string }).original_phrase);
    }
    expect(phrases.size).toBe(8);
  });

  it('has exactly 127 valid alternatives among 2,047 different final words', () => {
    const first = fixture.original_phrase.split(' ').slice(0, 11);
    const originalFinal = fixture.original_phrase.split(' ')[11];
    const alternatives = WORDLIST.filter((candidate) =>
      candidate !== originalFinal && validateMnemonic([...first, candidate].join(' '), WORDLIST));
    expect(alternatives).toHaveLength(fixture.valid_alternative_count);
    expect(alternatives[0]).toBe('actual');
    expect(`${alternatives.length}/2047`).toBe(fixture.random_different_baseline);
  });

  it('fails closed on the wrong type, length, encoding or public-call argument', async () => {
    const parser = createChecksumChallenge(fixedEntropy());
    expect(() => parser.parseResult(fixture.first_alternative)).toThrow(MESSAGES.notBytes);
    expect(() => parser.parseResult([...utf8(fixture.first_alternative)])).toThrow(MESSAGES.notBytes);
    expect(() => parser.parseResult(new Uint8Array())).toThrow('build_input() must return 1 to 256 bytes, but it returned 0.');
    expect(() => parser.parseResult(new Uint8Array(257).fill(97))).toThrow('build_input() must return 1 to 256 bytes, but it returned 257.');
    expect(parser.parseResult(new Uint8Array(256).fill(97))).toBe('a'.repeat(256));
    expect(() => parser.parseResult(Uint8Array.of(0xff))).toThrow(MESSAGES.utf8);
    expect(() => parser.parseResult(Uint8Array.of(0xed, 0xa0, 0x80))).toThrow(MESSAGES.utf8);
    for (const argument of [1, [], [null, null], false]) {
      const invalid = createChecksumChallenge(fixedEntropy());
      await expect(invalid.oracles.info(argument)).rejects.toThrow('Call oracle.info(None), with None as its only argument.');
      await expect(invalid.oracles.info(null)).rejects.toThrow(/game has ended/);
    }
  });

  it('uses the same words as the Python kit', () => {
    const kit = readFileSync(new URL('../../python/oracle.py', import.meta.url), 'utf8');
    for (const text of Object.values(MESSAGES)) {
      if (typeof text === 'string') expect(kit).toContain(text);
    }
    expect(kit).toContain('build_input() must return 1 to 256 bytes, but it returned {sent}.');
    expect(MESSAGES.length(5)).toBe('build_input() must return 1 to 256 bytes, but it returned 5.');
  });
});
