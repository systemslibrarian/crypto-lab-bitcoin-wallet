import {
  withReadingNotes,
  type ReadingData,
  type ReadingPaper,
  type StudentExerciseCard,
} from 'crypto-lab-hidden-bit/experiments';
import readingList from './reading.json';

/** One record of src/reading.json, the page's Further reading list. That list is written into
 * index.html and README.md by scripts/reading-sync.mjs (npm run reading:write). The relevant
 * sections were read from the catalog copies. DOI metadata was checked with Crossref on
 * 13 December 2026; the ePrint has no DOI. */
export interface ReadingRecord {
  readonly label: string;
  readonly citation: string;
  readonly doi: string | null;
  readonly catalogId: string;
  readonly checkedUtc: string;
  readonly officialSource?: string;
  readonly linkLabel?: string;
  readonly noDoiReason?: string;
  readonly note: string;
}

export const READING_LIST: readonly ReadingRecord[] = readingList;

/** The Challenge card also points at one source from inside its own panel: the Further reading
 * entry with this key, under the short name that the card's link shows. */
const DURASHARE = 'https://eprint.iacr.org/2026/2300';
const SHORT_NAMES: Readonly<Record<string, string>> = {
  [DURASHARE]: 'van de Graaf and Schiavinato Lopez (2026)',
};

/** Panel id (an element id on the page) to the entries its card cites, with the card's own
 * sentence. The same sentence closes that entry's note in src/reading.json. */
export const EXHIBIT_NOTES = {
  challenge: [
    { paper: DURASHARE, why: 'It describes how BIP-39 turns 128 to 256 random bits into 12 to 24 words, each word standing for its number in a fixed list of 2,048 words.' },
  ],
} as const;

function paperFromList(key: string): ReadingPaper {
  const record = READING_LIST.find((entry) => (entry.doi ?? entry.officialSource) === key);
  if (!record) throw new Error(`The Challenge cites ${key}, which is not in src/reading.json.`);
  return {
    ...(record.doi ? { doi: record.doi } : { url: record.officialSource }),
    cite: record.citation.replace(/\.$/, ''),
    short: SHORT_NAMES[key]!,
    library: record.catalogId,
    checkedUtc: record.checkedUtc,
  };
}

const CARD_READING: ReadingData = {
  papers: Object.fromEntries(Object.keys(SHORT_NAMES).map((key) => [key, paperFromList(key)])),
  exhibits: EXHIBIT_NOTES,
  labels: {},
};

export function withReading(id: keyof typeof EXHIBIT_NOTES, card: StudentExerciseCard): StudentExerciseCard {
  return withReadingNotes(CARD_READING, id, card);
}
