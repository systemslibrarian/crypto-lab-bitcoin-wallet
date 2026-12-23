import 'crypto-lab-hidden-bit/experiments/style.css';
import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';

import starter from '../python/starters/build_input.py?raw';
import solution from '../python/solutions/checksum_alternate.py?raw';
import { createChecksumChallenge } from './challenge/checksum-challenge';
import { withReading } from './reading';

export const PYTHON_STARTER = starter;
export const PYTHON_SOLUTION = solution;

/** The BIP-39 standard itself, at the section that defines the checksum and the 11-bit words. */
export const BIP39_SECTION = {
  href: 'https://github.com/bitcoin/bips/blob/master/bip-0039.mediawiki#generating-the-mnemonic',
  label: 'BIP-39, section "Generating the mnemonic"',
} as const;

const exercise: StudentExercise<string> = {
  id: 'bip39-final-word-build',
  label: 'Build a checksum-valid substitution',
  description: 'Keep the first eleven words, change the last word, and return a twelve-word phrase that the BIP-39 checksum still accepts.',
  inputHint: 'Return UTF-8 bytes: exactly twelve words from the official English BIP-39 word list, with one space between words.',
  apiHint: 'oracle.info(None) returns original_phrase and wordlist. function build_input() returns UTF-8 bytes.',
  metric: {
    kind: 'build',
    explanation: 'Each game uses a new random phrase. A game is a success when the first eleven words are unchanged, the last word is different, and the BIP-39 checksum accepts the new phrase.',
  },
  card: withReading('challenge', {
    construction: 'BIP-39 turns 128 random bits (the entropy) into twelve words. It adds 4 checksum bits, the first 4 bits of SHA-256 of the entropy, and splits the 132 bits into twelve groups of 11 bits. Each group is the number of one word in the list of 2,048 words.',
    game: 'Each game makes a new phrase. Keep its first eleven words and find a different last word that the checksum still accepts.',
    budget: 'One call to oracle.info(None). Nothing in this game is secret.',
    predict: 'How many of the 2,048 words can be the last word after these eleven words and still pass the checksum? How often would a random different last word win?',
    notes: ['Read: BIP-39, section "Generating the mnemonic". It says that the checksum is the first ENT / 32 bits of the SHA-256 hash of the entropy (4 bits for twelve words), and that each group of 11 bits is the number of one word.'],
    links: [BIP39_SECTION],
  }),
  starter: 'function build_input() { return new Uint8Array(); }',
  python: {
    starter: PYTHON_STARTER,
    apiHint: 'def build_input() -> bytes: call oracle.info(None) once. It returns a dict: "original_phrase" (twelve words in one text) and "wordlist" (the 2,048 words; wordlist.index(word) is the number of a word). Return your phrase as bytes, for example " ".join(words).encode("utf-8").',
  },
  worked: {
    source: 'function build_input() { return new Uint8Array(); }',
    pythonSource: PYTHON_SOLUTION,
    title: 'Try every last word and keep one that passes the checksum',
    prediction: 'Wins every game. A random different last word wins 127 times out of 2,047 (about 6.2%).',
    explanation: 'Each word is a number from 0 to 2,047, that is, 11 bits. Twelve words give 132 bits: 128 bits of entropy and then 4 checksum bits. The first eleven words fix the first 121 entropy bits. The last word holds the other 7 entropy bits and the 4 checksum bits. For each of the 128 values of those 7 bits, SHA-256 gives exactly one checksum, so exactly 128 last words pass. One of them is the original word, so exactly 127 other words win. The new phrase is a different wallet: it gives a different seed and different addresses. A valid checksum shows that a phrase was probably typed without a mistake; it does not show that it is your phrase.',
  },
  createGame: () => createChecksumChallenge(),
};

export function mountBitcoinWalletChallenge(panel: HTMLElement): void {
  panel.classList.add('student-workspace');
  panel.setAttribute('aria-label', 'Challenge');
  mountStudentWorkspace(panel, {
    exercises: [exercise],
    kind: 'Build',
    level: 'Intermediate',
    heading: 'Challenge',
    kicker: 'STUDENT-WRITTEN PYTHON',
    goal: 'Write Python that changes the last word of a twelve-word BIP-39 phrase so that the checksum still accepts the new phrase.',
    intro: 'The 4-bit checksum of a twelve-word phrase catches most typing mistakes, but it cannot tell whether a phrase is the one you wrote down. In each game you receive a new twelve-word phrase and the official list of 2,048 words. Keep the first eleven words, find a different last word that the checksum still accepts, and let the page check your answer.',
    rules: 'Each game makes 128 new random bits and turns them into a twelve-word phrase. Your program may call oracle.info(None) once; it returns the phrase and the word list. Return the new phrase as UTF-8 bytes: twelve words with one space between words. You win when all three rules hold: the first eleven words are unchanged, the last word is different, and the lab\'s BIP-39 checksum check accepts the phrase.',
    runtimeHint: 'Your Python runs in a closed part of the page, with a time limit for each game. The phrase and the word list are not secret. The page makes each phrase and checks your answer.',
    traceHint: 'This shows the oracle.info(None) call of the last game and its reply. It does not show the phrase that your program returned.',
    languages: ['python'],
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'Predict how many last words pass the checksum when the first eleven words stay the same.',
        'Run the worked solution on several new phrases.',
        'Change it to return a random different last word, run 100 games, and compare how often it wins with your prediction.',
        'Explain why a valid checksum catches most typing mistakes but does not prove that a phrase belongs to your wallet.',
      ],
      handIn: 'Hand in your Python code, the file from "Export experiment JSON" (it holds your prediction, the wins and the interval), and one sentence on the difference between "the checksum accepts this phrase" and "this is my wallet".',
    },
    defaultTrials: 10,
    maxTrials: 100,
    pythonKit: { href: 'bitcoin-wallet-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'bitcoin-wallet-checksum-experiment.json',
  });
}
