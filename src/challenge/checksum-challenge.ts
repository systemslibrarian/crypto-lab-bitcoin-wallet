import {
  createBudgetedGame,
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

/** Shortest and longest answer that the page reads, in bytes. */
export const MIN_ANSWER_BYTES = 1;
export const MAX_ANSWER_BYTES = 256;

/** Every text that the student can see. The Python kit uses the same words. */
export const MESSAGES = {
  infoArgument: 'Call oracle.info(None), with None as its only argument.',
  infoOnce: 'oracle.info(None) may be called only once in each game.',
  notBytes: 'build_input() must return bytes, for example phrase.encode("utf-8").',
  length: (sent: number) => `build_input() must return 1 to 256 bytes, but it returned ${sent}.`,
  utf8: 'build_input() must return valid UTF-8 text.',
  wonTitle: 'Checksum-valid substitution found',
  lostTitle: 'Phrase not accepted',
  won: 'The first eleven words are unchanged, the last word is different, and the BIP-39 checksum accepts the new phrase.',
  twelveWords: 'Return exactly twelve words from the BIP-39 English word list, with one space between words and nothing else.',
  firstEleven: 'The first eleven words must be the words of this game\'s phrase, in the same order.',
  differentLast: 'The last word must be different from the last word of this game\'s phrase.',
  checksum: 'The BIP-39 checksum rejects the new phrase: its last word does not fit the first eleven.',
} as const;

function freshEntropy(platform: BuildPlatform): Uint8Array {
  const value = platform.randomBytes(16);
  if (!(value instanceof Uint8Array) || value.length !== 16) {
    throw new Error('Random source returned invalid BIP-39 entropy.');
  }
  return value.slice();
}

/** Read the returned bytes as text. A byte-order mark is kept, so it is not part of a valid phrase. */
export function decodePhrase(raw: unknown): string {
  if (!(raw instanceof Uint8Array)) throw new TypeError(MESSAGES.notBytes);
  if (raw.length < MIN_ANSWER_BYTES || raw.length > MAX_ANSWER_BYTES) throw new TypeError(MESSAGES.length(raw.length));
  try {
    return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(raw);
  } catch {
    throw new TypeError(MESSAGES.utf8);
  }
}

/** The four checks of one answer, each on its own, and the result. */
export function judgePhrase(candidate: string, originalPhrase: string) {
  const originalWords = originalPhrase.split(' ');
  const words = candidate.split(' ');
  const twelveWords = words.length === 12 && words.every((word) => WORDLIST.includes(word));
  const firstElevenMatch = twelveWords
    && words.slice(0, 11).every((word, index) => word === originalWords[index]);
  const differentFinalWord = twelveWords && words[11] !== originalWords[11];
  const checksumValid = twelveWords && validateMnemonic(candidate, WORDLIST);
  const won = firstElevenMatch && differentFinalWord && checksumValid;

  return {
    won,
    title: won ? MESSAGES.wonTitle : MESSAGES.lostTitle,
    detail: won
      ? MESSAGES.won
      : !twelveWords
        ? MESSAGES.twelveWords
        : !firstElevenMatch
          ? MESSAGES.firstEleven
          : !differentFinalWord
            ? MESSAGES.differentLast
            : MESSAGES.checksum,
    record: {
      twelve_words: twelveWords,
      first_eleven_match: firstElevenMatch,
      different_final_word: differentFinalWord,
      checksum_valid: checksumValid,
    },
  };
}

/** A fresh BIP-39 final-word substitution game over 128-bit entropy. */
export function createChecksumChallenge(
  platform: BuildPlatform = webPlatform,
): StudentGame<string> {
  const originalPhrase = entropyToMnemonic(freshEntropy(platform), WORDLIST);
  let infoCalls = 0;

  return createBudgetedGame({
    budget: 0,
    // The game's own once-only rule below gives the plain message; the shared limit is only a backstop.
    publicLimit: 2,
    methods: {
      info: {
        counted: false,
        run(argument): WireValue {
          if (argument !== null) throw new TypeError(MESSAGES.infoArgument);
          infoCalls += 1;
          if (infoCalls > 1) throw new Error(MESSAGES.infoOnce);
          return { original_phrase: originalPhrase, wordlist: [...WORDLIST] };
        },
      },
    },
    parseResult: decodePhrase,
    judge: (candidate) => judgePhrase(candidate, originalPhrase),
  });
}
