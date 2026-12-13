import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import fixture from '../../python/fixtures/checksum-game.json';
import { createChecksumChallenge, type BuildPlatform } from './checksum-challenge';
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

describe('Bitcoin Wallet checksum Build challenger', () => {
  it('keeps the browser starter and solution identical to the Python kit', () => {
    expect(PYTHON_STARTER).toBe(readFileSync(new URL('../../python/starters/build_input.py', import.meta.url), 'utf8'));
    expect(PYTHON_SOLUTION).toBe(readFileSync(new URL('../../python/solutions/checksum_alternate.py', import.meta.url), 'utf8'));
  });

  it('exposes the published fixture and exact official wordlist once', async () => {
    const game = createChecksumChallenge(fixedEntropy());
    const info = await game.oracles.info(null) as { original_phrase: string; wordlist: string[] };
    expect(info.original_phrase).toBe(fixture.original_phrase);
    expect(info.wordlist).toEqual(WORDLIST);
    expect(info.wordlist).toHaveLength(2048);
    await expect(game.oracles.info(null)).rejects.toThrow(/at most 1 calls/);
  });

  it('accepts the independent known alternative and rejects original or changed-prefix phrases', async () => {
    const accepted = createChecksumChallenge(fixedEntropy());
    await accepted.oracles.info(null);
    await expect(accepted.finish(accepted.parseResult(new TextEncoder().encode(fixture.first_alternative))))
      .resolves.toMatchObject({ won: true, record: { first_eleven_match: true, different_final_word: true, checksum_valid: true } });

    const original = createChecksumChallenge(fixedEntropy());
    await expect(original.finish(original.parseResult(new TextEncoder().encode(fixture.original_phrase))))
      .resolves.toMatchObject({ won: false, record: { different_final_word: false } });

    const changedPrefix = fixture.first_alternative.replace('abandon ', 'ability ');
    const prefix = createChecksumChallenge(fixedEntropy());
    await expect(prefix.finish(prefix.parseResult(new TextEncoder().encode(changedPrefix))))
      .resolves.toMatchObject({ won: false, record: { first_eleven_match: false } });
  });

  it('has exactly 127 valid alternatives among 2,047 different final words', () => {
    const first = fixture.original_phrase.split(' ').slice(0, 11);
    const originalFinal = fixture.original_phrase.split(' ')[11];
    const alternatives = WORDLIST.filter((candidate) =>
      candidate !== originalFinal && validateMnemonic([...first, candidate].join(' '), WORDLIST));
    expect(alternatives).toHaveLength(fixture.valid_alternative_count);
    expect(alternatives[0]).toBe('actual');
    expect(alternatives.length / 2047).toBe(127 / 2047);
  });

  it('fails closed on the wrong type, length, encoding or public-call argument', async () => {
    const parser = createChecksumChallenge(fixedEntropy());
    expect(() => parser.parseResult(fixture.first_alternative)).toThrow(/must return bytes/);
    expect(() => parser.parseResult(new Uint8Array())).toThrow(/at least 1 bytes/);
    expect(() => parser.parseResult(new Uint8Array(257))).toThrow(/at most 256 bytes/);
    expect(() => parser.parseResult(Uint8Array.of(0xff))).toThrow(/valid UTF-8/);
    const invalid = createChecksumChallenge(fixedEntropy());
    await expect(invalid.oracles.info(1)).rejects.toThrow(/info\(None\)/);
    await expect(invalid.oracles.info(null)).rejects.toThrow(/game has ended/);
  });
});
