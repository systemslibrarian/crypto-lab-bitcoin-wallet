import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

import { EXHIBIT_NOTES, READING_LIST } from './reading';
import { EXHIBITS } from './strip';

/** What each label of the list names: the strip numbers it states, and the exhibits they are. */
const LABELS: Readonly<Record<string, { readonly from: number; readonly ids: readonly string[] }>> = {
  'Exhibits 1–2 — key and address pipeline': { from: 1, ids: ['key-address', 'byte-flow'] },
  'Exhibits 3–5 — BIP-39 and HD wallet': { from: 3, ids: ['seed-wallet', 'path-breakdown', 'bits-to-words'] },
  'Exhibit 6 — wallet concepts': { from: 6, ids: ['concepts'] },
  'Safety boundaries': { from: 7, ids: ['safety'] },
  Challenge: { from: 8, ids: ['challenge'] },
};

const read = (path: string): string => readFileSync(new URL(path, import.meta.url), 'utf8');
const page = read('../index.html');
const markup = page.slice(
  page.indexOf('<!-- BEGIN GENERATED FURTHER READING -->'),
  page.indexOf('<!-- END GENERATED FURTHER READING -->'),
);

describe('Further reading data', () => {
  it('pins the seven verified DOIs and one official no-DOI source in order', () => {
    expect(READING_LIST.map((record) => record.doi ?? record.officialSource)).toEqual([
      '10.1145/3319535.3354236',
      '10.1145/3460120.3484807',
      '10.1007/978-3-662-47854-7_31',
      'https://eprint.iacr.org/2026/2300',
      '10.1007/978-3-319-39555-5_9',
      '10.1515/tmmp-2016-0030',
      '10.1145/3830454.3832700',
      '10.14722/ndss.2026.242854',
    ]);
    expect(READING_LIST.map((record) => record.catalogId)).toEqual([
      'EP2019-0698', 'EP2021-1287', 'EP2014-0998', 'CL2611', 'CL4252', 'EP2016-0103', 'CL19697', 'CL11496',
    ]);
  });

  it('names real exhibits by their strip numbers and keeps notes fraction-free', () => {
    const named = new Set<string>();
    for (const record of READING_LIST) {
      for (const label of record.label.split(', ')) {
        named.add(label);
        expect(LABELS[label], label).toBeDefined();
        expect(record.note).toContain(`${label}: `);
      }
      expect(record.note).not.toMatch(/\b\d+\.\d+\b/);
    }
    expect([...named].sort()).toEqual(Object.keys(LABELS).sort());

    const drawn = read('./ui.ts') + read('./main.ts');
    for (const { from, ids } of Object.values(LABELS)) {
      expect(EXHIBITS.slice(from - 1, from - 1 + ids.length).map(({ id }) => id)).toEqual(ids);
      for (const id of ids) expect(drawn).toMatch(new RegExp(`\\bid(?:: | = )'${id}'`));
    }
    expect(Object.values(LABELS).flatMap(({ ids }) => ids)).toEqual(EXHIBITS.map(({ id }) => id));
  });

  it("closes the source's note with the Challenge card's own sentence", () => {
    for (const [id, entries] of Object.entries(EXHIBIT_NOTES)) {
      expect(EXHIBITS.some((exhibit) => exhibit.id === id), id).toBe(true);
      for (const entry of entries) {
        expect(entry.why).not.toMatch(/\b\d+\.\d+\b/);
        const record = READING_LIST.find((item) => (item.doi ?? item.officialSource) === entry.paper);
        expect(record?.note.endsWith(entry.why)).toBe(true);
      }
    }
  });

  it('renders matching DOI text in the generated section', () => {
    expect(markup).toContain('>Further reading</h2>');
    for (const record of READING_LIST) {
      if (record.doi) {
        expect(markup).toContain(`href="https://doi.org/${record.doi}"`);
        expect(markup).toContain(`>doi:${record.doi}</a>`);
      } else {
        expect(markup).toContain(`href="${record.officialSource}"`);
        expect(markup).toContain('>Official source (no DOI)</a>');
      }
    }
  });
});
