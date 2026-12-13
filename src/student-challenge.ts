import 'crypto-lab-hidden-bit/experiments/style.css';
import { mountStudentWorkspace, type StudentExercise } from 'crypto-lab-hidden-bit/experiments';

import starter from '../python/starters/build_input.py?raw';
import solution from '../python/solutions/checksum_alternate.py?raw';
import { createChecksumChallenge } from './challenge/checksum-challenge';
import { withReading } from './reading';

export const PYTHON_STARTER = starter;
export const PYTHON_SOLUTION = solution;

const exercise: StudentExercise<string> = {
  id: 'bip39-final-word-build',
  label: 'Build a checksum-valid substitution',
  description: 'Keep eleven words fixed, replace the final word, and return a different twelve-word phrase whose BIP-39 checksum still validates.',
  inputHint: 'Return UTF-8 bytes containing exactly twelve official English BIP-39 words separated by single spaces.',
  apiHint: 'The read-only global oracle offers info(None), returning original_phrase and wordlist. function build_input() returns UTF-8 bytes.',
  metric: {
    kind: 'build',
    explanation: 'Each trial samples fresh 128-bit entropy. Success means the first eleven words are unchanged, the final word differs, and the resulting BIP-39 checksum validates.',
  },
  card: withReading('challenge', {
    construction: 'BIP-39 English encoding of fresh 128-bit entropy into twelve words with a four-bit checksum',
    game: 'Find a different final word that keeps the fresh phrase checksum-valid without changing its first eleven words.',
    budget: 'One public info(None) call; no secret or adaptive oracle calls.',
    predict: 'Enumeration succeeds on every fresh phrase. A uniformly random different final word succeeds with exact probability 127/2047.',
  }),
  starter: 'function build_input() { return new Uint8Array(); }',
  python: {
    starter: PYTHON_STARTER,
    apiHint: 'def build_input() -> bytes calls the read-only global oracle.info(None) once, then returns a UTF-8 twelve-word phrase.',
  },
  worked: {
    source: 'function build_input() { return new Uint8Array(); }',
    pythonSource: PYTHON_SOLUTION,
    title: 'Enumerate the checksum-compatible final words',
    prediction: 'Every fresh phrase is solved; a random different final word wins 127 times out of 2047.',
    explanation: 'The first eleven indices fix 121 of the 128 entropy bits. Each of the 128 possible remaining seven-bit suffixes determines one four-bit checksum, so exactly 128 final-word indices validate. The supplied word is one of them and at least 127 alternatives remain.',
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
    goal: 'Write Python that replaces one BIP-39 word and measures whether the checksum still accepts the changed phrase.',
    intro: 'A mnemonic checksum catches many mistakes, but it is not proof that a phrase is the one you intended. In each trial you receive a fresh twelve-word phrase and the official wordlist. Keep the first eleven words, find a different final word that still validates, and watch the browser check your result.',
    rules: 'Each trial samples fresh 128-bit entropy and exposes only its twelve-word phrase plus the official 2,048-word English vocabulary through one read-only public call. Return UTF-8 bytes containing exactly twelve single-space-separated words. A win requires the first eleven words to match, the last word to differ, and the authoritative BIP-39 checksum to validate.',
    runtimeHint: 'Python runs in an isolated worker with an external deadline. The phrase and wordlist are public teaching inputs; the page keeps fresh entropy and checking state in the browser.',
    traceHint: 'The transcript records the public phrase/wordlist call and four Boolean checker conditions. It does not store entropy, derived seeds, private keys or student results containing secrets.',
    languages: ['python'],
    classroom: {
      title: 'A classroom experiment',
      steps: [
        'Predict how many possible final words remain checksum-valid when eleven word indices are fixed.',
        'Run the enumerating solution on several fresh phrases.',
        'Try a uniformly selected different final word and compare its measured rate with 127/2047.',
        'Explain why a valid checksum detects many transcription errors but does not authenticate the intended wallet.',
      ],
      handIn: 'Submit the Python source, prediction, completed run identifier, successes and interval, plus a sentence separating checksum validity from wallet identity.',
    },
    defaultTrials: 10,
    maxTrials: 100,
    pythonKit: { href: 'bitcoin-wallet-python-kit.zip', label: 'Download the Python kit' },
    exportFilename: 'bitcoin-wallet-checksum-experiment.json',
  });
}
