#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const VERSION_TARGETS = [
  { file: 'plugin.json', kind: 'single' },
  { file: 'plugins/agentflow/package.json', kind: 'single' },
  { file: 'gemini-extension.json', kind: 'single' },
  { file: '.claude-plugin/plugin.json', kind: 'single' },
  { file: '.claude-plugin/marketplace.json', kind: 'single' },
  { file: '.codex-plugin/plugin.json', kind: 'single' },
  { file: '.cursor-plugin/plugin.json', kind: 'single' },
  { file: '.devin-plugin/plugin.json', kind: 'single' },
  { file: '.factory-plugin/plugin.json', kind: 'single' },
  { file: 'package-lock.json', kind: 'lock' },
];

const SINGLE_VERSION = /("version"\s*:\s*")([^"]*)(")/;
const ROOT_VERSION = /(^  "version"\s*:\s*")([^"]*)(")/m;

function parseJson(text, path) {
  try { return JSON.parse(text); }
  catch (e) { throw new Error(`invalid JSON in ${path}: ${e.message}`); }
}

function requireVersion(value, label) {
  if (typeof value !== 'string' || !value.trim()) {
    throw new Error(`${label} has no valid version string`);
  }
  return value;
}

function readSourceVersion(root) {
  const path = join(root, 'package.json');
  if (!existsSync(path)) throw new Error('missing source manifest: package.json');
  return requireVersion(parseJson(readFileSync(path, 'utf8'), 'package.json').version, 'package.json');
}

function replaceOnce(text, pattern, version, label) {
  if (!pattern.test(text)) throw new Error(`version field not found in ${label}`);
  return text.replace(pattern, (_, before, _old, after) => `${before}${version}${after}`);
}

function setLockVersions(text, version) {
  const parsed = parseJson(text, 'package-lock.json');
  requireVersion(parsed.version, 'package-lock.json');
  if (!parsed.packages || !parsed.packages['']) {
    throw new Error('package-lock.json has no root package entry');
  }
  requireVersion(parsed.packages[''].version, 'package-lock.json root package');
  let next = replaceOnce(text, ROOT_VERSION, version, 'package-lock.json');
  const rootStart = next.indexOf('\n    "": {');
  if (rootStart === -1) throw new Error('package-lock.json has no root package block');
  const head = next.slice(0, rootStart);
  const tail = next.slice(rootStart);
  next = head + replaceOnce(tail, SINGLE_VERSION, version, 'package-lock.json packages[""]');
  return next;
}

function updateTarget(text, kind, version, file) {
  if (kind === 'lock') return setLockVersions(text, version);
  parseJson(text, file);
  return replaceOnce(text, SINGLE_VERSION, version, file);
}

function targetVersion(text, kind, file, expected) {
  if (kind === 'lock') {
    const parsed = parseJson(text, file);
    return [parsed.version, parsed.packages[''].version].find((value) => value !== expected);
  }
  return text.match(SINGLE_VERSION)?.[2];
}

export function syncManifests(root, { check = false } = {}) {
  const version = readSourceVersion(root);
  const mismatches = [];
  const updated = [];

  for (const target of VERSION_TARGETS) {
    const path = join(root, target.file);
    if (!existsSync(path)) throw new Error(`missing manifest: ${target.file}`);
    const before = readFileSync(path, 'utf8');
    const after = updateTarget(before, target.kind, version, target.file);

    if (before !== after) {
      if (check) {
        const actual = targetVersion(before, target.kind, target.file, version);
        mismatches.push({ file: target.file, actual: actual ?? 'unknown', expected: version });
      } else {
        writeFileSync(path, after);
        updated.push(target.file);
      }
    }
  }

  return { version, mismatches, updated };
}

function main(argv = process.argv.slice(2), cwd = process.cwd()) {
  const args = new Set(argv);
  const unknown = [...args].filter((arg) => arg !== '--check');
  if (unknown.length) {
    console.error(`sync-manifests: unknown argument ${unknown[0]}`);
    return 2;
  }
  const check = args.has('--check');
  try {
    const { version, mismatches, updated } = syncManifests(cwd, { check });
    if (check) {
      if (mismatches.length) {
        for (const m of mismatches) {
          console.error(`version drift: ${m.file} is ${m.actual}, expected ${m.expected}`);
        }
        return 1;
      }
      console.log(`manifests ok at ${version}`);
      return 0;
    }
    if (updated.length) {
      for (const file of updated) console.log(`updated ${file}`);
      console.log(`synced ${updated.length} target(s) to ${version}`);
    } else {
      console.log(`manifests already at ${version}`);
    }
    return 0;
  } catch (e) {
    console.error(`sync-manifests: ${e.message}`);
    return 1;
  }
}

const invokedPath = process.argv[1] ? realpathSync(resolve(process.argv[1])) : '';
if (invokedPath === realpathSync(fileURLToPath(import.meta.url))) {
  process.exitCode = main();
}
