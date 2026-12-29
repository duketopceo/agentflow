import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { syncManifests, VERSION_TARGETS } from '../scripts/sync-manifests.mjs';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const scriptPath = join(repoRoot, 'scripts/sync-manifests.mjs');
const baseVersion = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8')).version;

function copyReleaseFiles(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agentflow-manifests-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  copyFileSync(join(repoRoot, 'package.json'), join(dir, 'package.json'));
  for (const target of VERSION_TARGETS) {
    const source = join(repoRoot, target.file);
    const dest = join(dir, target.file);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(source, dest);
  }
  return dir;
}

test('manifest check passes on the repository copy', (t) => {
  const dir = copyReleaseFiles(t);
  const result = syncManifests(dir, { check: true });
  assert.equal(result.mismatches.length, 0);
  assert.equal(result.updated.length, 0);
});

test('check reports drift and sync repairs it without reformatting', (t) => {
  const dir = copyReleaseFiles(t);
  const target = join(dir, '.claude-plugin/plugin.json');
  const original = readFileSync(target, 'utf8');
  const drifted = original.replace(`"version": "${baseVersion}"`, '"version": "9.9.9"');
  writeFileSync(target, drifted);

  const check = syncManifests(dir, { check: true });
  assert.deepEqual(check.mismatches, [{ file: '.claude-plugin/plugin.json', actual: '9.9.9', expected: baseVersion }]);

  const sync = syncManifests(dir);
  assert.deepEqual(sync.updated, ['.claude-plugin/plugin.json']);
  const repaired = readFileSync(target, 'utf8');
  assert.equal(repaired, original);
  assert.equal(repaired.endsWith('}'), true);
  assert.equal(syncManifests(dir, { check: true }).mismatches.length, 0);
});

test('sync propagates a new package version to every manifest and lock root', (t) => {
  const dir = copyReleaseFiles(t);
  const pkgPath = join(dir, 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  pkg.version = '1.2.3';
  writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

  const beforeLock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  const dependencyKey = 'node_modules/@opencode-ai/plugin';
  const dependencyVersion = beforeLock.packages[dependencyKey].version;
  const result = syncManifests(dir);
  assert.equal(result.version, '1.2.3');
  assert.equal(result.updated.length, VERSION_TARGETS.length);

  for (const target of VERSION_TARGETS.filter((entry) => entry.kind === 'single')) {
    const json = JSON.parse(readFileSync(join(dir, target.file), 'utf8'));
    const actual = target.file === '.claude-plugin/marketplace.json' ? json.metadata.version : json.version;
    assert.equal(actual, '1.2.3', target.file);
  }
  const afterLock = JSON.parse(readFileSync(join(dir, 'package-lock.json'), 'utf8'));
  assert.equal(afterLock.version, '1.2.3');
  assert.equal(afterLock.packages[''].version, '1.2.3');
  assert.equal(afterLock.packages[dependencyKey].version, dependencyVersion);
});

test('missing target manifest fails the CLI check clearly', (t) => {
  const dir = copyReleaseFiles(t);
  rmSync(join(dir, 'plugin.json'));
  const result = spawnSync(process.execPath, [scriptPath, '--check'], { cwd: dir, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /missing manifest: plugin\.json/);
});

test('CLI check exits non-zero on drift', (t) => {
  const dir = copyReleaseFiles(t);
  const target = join(dir, 'gemini-extension.json');
  writeFileSync(target, readFileSync(target, 'utf8').replace(`"version": "${baseVersion}"`, '"version": "0.0.1"'));
  const result = spawnSync(process.execPath, [scriptPath, '--check'], { cwd: dir, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, new RegExp(`version drift: gemini-extension\\.json is 0\\.0\\.1, expected ${baseVersion.replace(/\./g, '\\.')}`));
});
