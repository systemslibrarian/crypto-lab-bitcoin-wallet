import {
  createBudgetedGame,
  readBytes,
  type StudentGame,
  type WireValue,
} from 'crypto-lab-hidden-bit/experiments';

import { entropyToMnemonic, validateMnemonic } from '../engine';
import { WORDLIST } from '../wordlist';

export interface BuildPlatform {
  randomBytes(length: number): Uint8Array;
}

const webPlatform: BuildPlatform = {
  randomBytes: (length) => crypto.getRandomValues(new Uint8Array(length)),
};

function freshEntropy(platform: BuildPlatform): Uint8Array {
  const value = platform.randomBytes(16);
  if (!(value instanceof Uint8Array) || value.length !== 16) {
    throw new Error('Random source returned invalid BIP-39 entropy.');
  }
  return value.slice();
}

function decodePhrase(raw: unknown): string {
  if (!(raw instanceof Uint8Array)) {
    throw new TypeError('build_input() must return bytes containing UTF-8 text.');
  }
  const bytes = readBytes(raw, 'build_input()', { min: 1, max: 256 });
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new TypeError('build_input() must contain valid UTF-8 text.');
  }
}

/** A fresh BIP-39 final-word substitution game over 128-bit entropy. */
export function createChecksumChallenge(
  platform: BuildPlatform = webPlatform,
): StudentGame<string> {
  const originalPhrase = entropyToMnemonic(freshEntropy(platform), WORDLIST);
  const originalWords = originalPhrase.split(' ');

  return createBudgetedGame({
    budget: 0,
    publicLimit: 1,
    methods: {
      info: {
        counted: false,
        run(argument): WireValue {
          if (argument !== null) throw new TypeError('Call info(None).');
          return { original_phrase: originalPhrase, wordlist: [...WORDLIST] };
        },
      },
    },
    parseResult: decodePhrase,
    judge(candidate) {
      const words = candidate.split(' ');
      const twelveWords = words.length === 12 && words.every((word) => WORDLIST.includes(word));
      const firstElevenMatch = twelveWords
        && words.slice(0, 11).every((word, index) => word === originalWords[index]);
      const differentFinalWord = twelveWords && words[11] !== originalWords[11];
      const checksumValid = twelveWords && validateMnemonic(candidate, WORDLIST);
      const won = firstElevenMatch && differentFinalWord && checksumValid;

      return {
        won,
        title: won ? 'Checksum-valid substitution found' : 'Candidate phrase rejected',
        detail: won
          ? 'The first eleven words stayed fixed, the final word changed, and the resulting twelve-word phrase still has a valid BIP-39 checksum.'
          : !twelveWords
            ? 'Return exactly twelve official BIP-39 English words separated by single spaces.'
            : !firstElevenMatch
              ? 'Keep the first eleven words exactly as supplied by the fresh game.'
              : !differentFinalWord
                ? 'The final word must differ from the supplied phrase.'
                : 'The substituted final word does not carry the checksum required by this phrase.',
        record: {
          twelve_words: twelveWords,
          first_eleven_match: firstElevenMatch,
          different_final_word: differentFinalWord,
          checksum_valid: checksumValid,
        },
      };
    },
  });
}
