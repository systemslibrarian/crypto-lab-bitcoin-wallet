/** Tier B mutations: each one breaks one part of the Build game (a win rule, a
 * limit, the fresh randomness, a parsing rule or what info() discloses). Every
 * mutant must build, change the production artifact and fail its named owner
 * test; the exact clean source and artifact are then restored, all in an
 * isolated copy. */
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const temporary = mkdtempSync(join(tmpdir(), 'bitcoin-wallet-challenge-mutation-'));
const sourceFile = 'src/challenge/checksum-challenge.ts';
const testFile = 'src/challenge/checksum-challenge.test.ts';
const original = readFileSync(join(root, sourceFile), 'utf8');
const RULES = 'judges each win rule on its own';
const FAIL_CLOSED = 'fails closed on the wrong type, length, encoding or public-call argument';
const INFO = 'exposes the published fixture and exact official wordlist once';
const mutations = [
  { name: 'Build win/lose condition inverted', owner: 'accepts the independent known alternative and rejects original or changed-prefix phrases',
    before: 'const won = firstElevenMatch && differentFinalWord && checksumValid;', after: 'const won = !(firstElevenMatch && differentFinalWord && checksumValid);' },
  { name: 'checksum rule dropped', owner: RULES,
    before: 'const won = firstElevenMatch && differentFinalWord && checksumValid;', after: 'const won = firstElevenMatch && differentFinalWord;' },
  { name: 'first-eleven rule dropped', owner: RULES,
    before: 'const won = firstElevenMatch && differentFinalWord && checksumValid;', after: 'const won = twelveWords && differentFinalWord && checksumValid;' },
  { name: 'different-last-word rule dropped', owner: RULES,
    before: 'const won = firstElevenMatch && differentFinalWord && checksumValid;', after: 'const won = firstElevenMatch && checksumValid;' },
  { name: 'word count not exactly twelve', owner: RULES,
    before: 'words.length === 12 &&', after: 'words.length >= 12 &&' },
  { name: 'checksum failure explained as a same last word', owner: RULES,
    before: ': MESSAGES.checksum,', after: ': MESSAGES.differentLast,' },
  { name: 'byte-order mark stripped before judging', owner: 'keeps a byte-order mark and other odd text out of a phrase',
    before: 'ignoreBOM: true', after: 'ignoreBOM: false' },
  { name: 'fixed entropy instead of fresh randomness', owner: 'draws a fresh phrase for every game',
    before: 'crypto.getRandomValues(new Uint8Array(length))', after: 'new Uint8Array(length)' },
  { name: 'info(None) allowed twice', owner: INFO,
    before: 'if (infoCalls > 1)', after: 'if (infoCalls > 2)' },
  { name: 'info discloses a shortened wordlist', owner: INFO,
    before: 'wordlist: [...WORDLIST]', after: 'wordlist: WORDLIST.slice(1)' },
  { name: 'info argument not checked', owner: FAIL_CLOSED,
    before: 'if (argument !== null) throw', after: 'if (argument === undefined) throw' },
  { name: 'answer of 257 bytes accepted', owner: FAIL_CLOSED,
    before: 'raw.length > MAX_ANSWER_BYTES', after: 'raw.length > MAX_ANSWER_BYTES + 1' },
  { name: 'invalid UTF-8 accepted', owner: FAIL_CLOSED,
    before: "fatal: true", after: "fatal: false" },
];

function run(command, args) {
  return spawnSync(command, args, { cwd: temporary, encoding: 'utf8', timeout: 600_000, maxBuffer: 32 * 1024 * 1024 });
}

function requirePass(command, args, label) {
  const result = run(command, args);
  if (result.error || result.status !== 0) throw new Error(`${label}\n${result.stdout}\n${result.stderr}`);
  return result;
}

function artifactHash() {
  const dist = join(temporary, 'dist');
  const files = [];
  const walk = (directory) => {
    for (const entry of readdirSync(directory).sort()) {
      const path = join(directory, entry);
      if (statSync(path).isDirectory()) walk(path);
      else files.push(path);
    }
  };
  walk(dist);
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(relative(dist, file));
    hash.update(readFileSync(file));
  }
  return hash.digest('hex');
}

const build = () => {
  requirePass('npm', ['run', 'build'], 'production build failed');
  return artifactHash();
};
const focusedTest = () => run('npx', ['vitest', 'run', testFile]);
const restore = () => writeFileSync(join(temporary, sourceFile), original);
const skipped = new Set(['.git', 'node_modules', 'dist', 'test-results', 'playwright-report', 'mutation-logs']);
const evidence = {
  recordedAt: new Date().toISOString(),
  tier: 'B',
  baselinePassed: false,
  baselineArtifactSha256: '',
  sourceSha256: createHash('sha256').update(original).digest('hex'),
  mutations: [],
  allKilled: false,
  restored: false,
  restoredArtifactSha256: '',
};

try {
  cpSync(root, temporary, { recursive: true, filter: (path) => !skipped.has(relative(root, path).split(/[\\/]/)[0]) });
  symlinkSync(join(root, 'node_modules'), join(temporary, 'node_modules'), 'dir');
  const baselineTest = focusedTest();
  if (baselineTest.status !== 0) throw new Error(`baseline focused test failed\n${baselineTest.stdout}\n${baselineTest.stderr}`);
  evidence.baselinePassed = true;
  evidence.baselineArtifactSha256 = build();

  for (const mutation of mutations) {
    if (original.split(mutation.before).length !== 2) throw new Error(`the anchor of "${mutation.name}" must occur exactly once`);
    writeFileSync(join(temporary, sourceFile), original.replace(mutation.before, mutation.after));
    const record = { name: mutation.name, owner: mutation.owner, mutantArtifactSha256: build(), killed: false };
    if (record.mutantArtifactSha256 === evidence.baselineArtifactSha256) {
      throw new Error(`"${mutation.name}" did not change the production artifact`);
    }
    const mutantTest = run('npx', ['vitest', 'run', testFile, '-t', mutation.owner]);
    const output = (mutantTest.stdout + mutantTest.stderr).replace(/\x1b\[[0-9;]*m/g, '');
    record.killed = mutantTest.status !== 0 && output.includes(mutation.owner) && /AssertionError|expected .* to/.test(output);
    evidence.mutations.push(record);
    console.log(`${record.killed ? 'KILLED' : 'MISSED'}: ${mutation.name} (${mutation.owner})`);
    restore();
  }
  evidence.allKilled = evidence.mutations.every((mutation) => mutation.killed);

  restore();
  const restoredTest = focusedTest();
  evidence.restoredArtifactSha256 = build();
  evidence.restored = restoredTest.status === 0
    && evidence.restoredArtifactSha256 === evidence.baselineArtifactSha256
    && readFileSync(join(temporary, sourceFile), 'utf8') === original
    && readFileSync(join(root, sourceFile), 'utf8') === original;
  if (!evidence.restored) throw new Error('restoration did not return the exact source, artifact and passing owner');
  writeFileSync(join(root, 'mutation-evidence-challenge.json'), JSON.stringify(evidence, null, 2) + '\n');
  if (!evidence.allKilled) throw new Error(`deliberate mistakes missed: ${evidence.mutations.filter((m) => !m.killed).map((m) => m.name).join('; ')}`);
  console.log(`All ${mutations.length} deliberate mistakes were caught by their named owners; exact artifact restored.`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
