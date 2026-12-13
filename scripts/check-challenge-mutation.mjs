/** Tier B mutation: invert the authoritative Build win/lose condition. The
 * mutant must build, change the production artifact, fail its named owner and
 * restore the exact clean source and artifact in an isolated copy. */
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
const owner = 'accepts the independent known alternative and rejects original or changed-prefix phrases';
const original = readFileSync(join(root, sourceFile), 'utf8');
const before = 'const won = firstElevenMatch && differentFinalWord && checksumValid;';
const after = 'const won = !(firstElevenMatch && differentFinalWord && checksumValid);';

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
  mutation: { name: 'Build win/lose condition inverted', owner, mutantArtifactSha256: '', killed: false },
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

  const current = readFileSync(join(temporary, sourceFile), 'utf8');
  if (current.split(before).length !== 2) throw new Error('the win/lose mutation anchor must occur exactly once');
  writeFileSync(join(temporary, sourceFile), current.replace(before, after));
  evidence.mutation.mutantArtifactSha256 = build();
  if (evidence.mutation.mutantArtifactSha256 === evidence.baselineArtifactSha256) {
    throw new Error('the win/lose mutation did not change the production artifact');
  }
  const mutantTest = focusedTest();
  const output = mutantTest.stdout + mutantTest.stderr;
  if (mutantTest.status === 0 || !output.includes(owner) || !/AssertionError|expected .* to/.test(output)) {
    throw new Error(`the named owner did not kill the win/lose mutant\n${output}`);
  }
  evidence.mutation.killed = true;

  restore();
  const restoredTest = focusedTest();
  evidence.restoredArtifactSha256 = build();
  evidence.restored = restoredTest.status === 0
    && evidence.restoredArtifactSha256 === evidence.baselineArtifactSha256
    && readFileSync(join(temporary, sourceFile), 'utf8') === original
    && readFileSync(join(root, sourceFile), 'utf8') === original;
  if (!evidence.restored) throw new Error('restoration did not return the exact source, artifact and passing owner');
  writeFileSync(join(root, 'mutation-evidence-challenge.json'), JSON.stringify(evidence, null, 2) + '\n');
  console.log(`KILLED: Build win/lose condition inverted (${owner}); exact artifact restored.`);
} finally {
  rmSync(temporary, { recursive: true, force: true });
}
