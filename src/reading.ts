import {
  renderReadingSection,
  withReadingNotes,
  type ReadingData,
  type StudentExerciseCard,
} from 'crypto-lab-hidden-bit/experiments';

/** The relevant sections were read from the catalog copies. DOI metadata was
 * checked with Crossref on 13 December 2026; the ePrint has no DOI. */
export const READING_DATA = {
  papers: {
    formalWallets: {
      doi: '10.1145/3319535.3354236',
      cite: 'Poulami Das, Sebastian Faust and Julian Loss, “A Formal Treatment of Deterministic Wallets,” Proceedings of the 2019 ACM SIGSAC Conference on Computer and Communications Security, 2019, pp. 651–668',
      short: 'Das, Faust and Loss (2019)',
      library: 'EP2019-0698',
      checkedUtc: '2026-12-13',
    },
    exactBip32: {
      doi: '10.1145/3460120.3484807',
      cite: 'Poulami Das, Andreas Erwig, Sebastian Faust, Julian Loss and Siavash Riahi, “The Exact Security of BIP32 Wallets,” Proceedings of the 2021 ACM SIGSAC Conference on Computer and Communications Security, 2021, pp. 1020–1042',
      short: 'Das et al. (2021)',
      library: 'EP2021-1287',
      checkedUtc: '2026-12-13',
    },
    leakage: {
      doi: '10.1007/978-3-662-47854-7_31',
      cite: 'Gus Gutoski and Douglas Stebila, “Hierarchical Deterministic Bitcoin Wallets that Tolerate Key Leakage,” Lecture Notes in Computer Science, 2015, pp. 497–504',
      short: 'Gutoski and Stebila (2015)',
      library: 'EP2014-0998',
      checkedUtc: '2026-12-13',
    },
    durashare: {
      url: 'https://eprint.iacr.org/2026/2300',
      cite: 'Jeroen van de Graaf and Renato Schiavinato Lopez, “DuraShare: BIP39-native secret sharing with full manual fallback,” IACR Cryptology ePrint Archive, Report 2026/2300, 2026',
      short: 'van de Graaf and Schiavinato Lopez (2026)',
      library: 'CL2611',
      checkedUtc: '2026-12-13',
    },
    threshold: {
      doi: '10.1007/978-3-319-39555-5_9',
      cite: 'Rosario Gennaro, Steven Goldfeder and Arvind Narayanan, “Threshold-Optimal DSA/ECDSA Signatures and an Application to Bitcoin Wallet Security,” Lecture Notes in Computer Science, 2016, pp. 156–174',
      short: 'Gennaro, Goldfeder and Narayanan (2016)',
      library: 'CL4252',
      checkedUtc: '2026-12-13',
    },
  },
  exhibits: {
    'key-h2': [
      { paper: 'formalWallets', why: 'The security model separates deterministic derivation, signing correctness, unlinkability and compromise boundaries.' },
    ],
    'seed-h2': [
      { paper: 'exactBip32', why: 'The normal and hardened derivation analyses delimit what the BIP-32 path walkthrough does and does not establish.' },
      { paper: 'durashare', why: 'The BIP-39 encoding discussion identifies the permitted entropy/checksum structure and treats the checksum as error detection rather than authentication.' },
    ],
    'concepts-h2': [
      { paper: 'leakage', why: 'The non-hardened relation shows how an xpub plus one matching child private key exposes its parent branch.' },
      { paper: 'threshold', why: 'The threshold protocol makes clear that deterministic derivation alone does not distribute signing authority.' },
    ],
    'safety-h2': [
      { paper: 'formalWallets', why: 'The compromise experiments distinguish fresh-address hygiene from protection after secret-key leakage.' },
      { paper: 'threshold', why: 'The wallet application discusses both compromise resistance and the availability cost of requiring a signing quorum.' },
    ],
    challenge: [
      { paper: 'durashare', why: 'It describes how BIP-39 turns 128 to 256 random bits into 12 to 24 words, each word standing for its number in a fixed list of 2,048 words.' },
    ],
  },
  labels: {
    'key-h2': 'Exhibits 1–2 — key and address pipeline',
    'seed-h2': 'Exhibits 3–5 — BIP-39 and HD wallet',
    'concepts-h2': 'Exhibit 6 — wallet concepts',
    'safety-h2': 'Safety boundaries',
    challenge: 'Challenge',
  },
} as const satisfies ReadingData;

export function withReading(id: string, card: StudentExerciseCard): StudentExerciseCard {
  return withReadingNotes(READING_DATA, id, card);
}

export function readingSectionMarkup(): string {
  return renderReadingSection(READING_DATA);
}
