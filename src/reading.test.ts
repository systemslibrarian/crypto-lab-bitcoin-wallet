import { describe, expect, it } from 'vitest';

import { READING_DATA, readingSectionMarkup } from './reading';

describe('Further reading data', () => {
  it('pins the four verified DOIs and one official no-DOI source in order', () => {
    expect(Object.values(READING_DATA.papers).map((paper) => 'doi' in paper ? paper.doi : paper.url)).toEqual([
      '10.1145/3319535.3354236',
      '10.1145/3460120.3484807',
      '10.1007/978-3-662-47854-7_31',
      'https://eprint.iacr.org/2026/2300',
      '10.1007/978-3-319-39555-5_9',
    ]);
    expect(Object.values(READING_DATA.papers).map((paper) => paper.library)).toEqual([
      'EP2019-0698', 'EP2021-1287', 'EP2014-0998', 'CL2611', 'CL4252',
    ]);
  });

  it('names real exhibit ids, keeps notes fraction-free and renders matching DOI text', () => {
    const ids = new Set(['key-h2', 'seed-h2', 'concepts-h2', 'safety-h2', 'challenge']);
    for (const [id, entries] of Object.entries(READING_DATA.exhibits)) {
      expect(ids.has(id), id).toBe(true);
      for (const entry of entries) expect(entry.why).not.toMatch(/\b\d+\.\d+\b/);
    }
    const markup = readingSectionMarkup();
    expect(markup).toContain('>Further reading</h2>');
    for (const paper of Object.values(READING_DATA.papers)) {
      if ('doi' in paper) {
        expect(markup).toContain(`href="https://doi.org/${paper.doi}"`);
        expect(markup).toContain(`>doi:${paper.doi}</a>`);
      } else {
        expect(markup).toContain(`href="${paper.url}"`);
        expect(markup).toContain('>Official source (no DOI)</a>');
      }
    }
  });
});
