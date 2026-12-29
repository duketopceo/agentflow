#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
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

const SINGLE_VERSION = /("version"\s*:\s*")[^"]*(")/;
const ROOT_VERSION = /(^  "version"\s*:\s*")[^"]*(")/m;
const WORKSPACE_VERSION = /("version"\s*:\s*")[^"]*(")/;

function parseJson(text, path) {
  try { return JSON.parse(text); }
  catch (e) { throw new Error(`invalid JSON in ${path}: ${e.message}`); }
}

function readSourceVersion(root) {
  const path = join(root, 'package.json');
  if (!existsSync(path)) throw new Error('missing source manifest: package.json');
  const version = parseJson(readFileSync(path, 'utf8'), 'package.json').version;
  if (typeof version !== 'string' || !version.trim()) {
    throw new Error('package.json has no valid version string');
  }
  return version;
}

function replaceOnce(text, pattern, version, label) {
  if (!pattern.test(text)) throw new Error(`version field not found in ${label}`);
  return text.replace(pattern, (_, before, after) => `${before}${version}${after}`);
}

function setLockVersions(text, version) {
  const parsed = parseJson(text, 'package-lock.json');
  if (!parsed.packages || !parsed.packages['']) {
    throw new Error('package-lock.json has no root package entry');
  }
  let next = replaceOnce(text, ROOT_VERSION, version, 'package-lock.json');
  const rootStart = next.indexOf('\n    "": {');
  if (rootStart === -1) throw new Error('package-lock.json has no root package block');
  const head = next.slice(0, rootStart);
  const tail = next.slice(rootStart);
  next = head + replaceOnce(tail, WORKSPACE_VERSION, version, 'package-lock.json packages[""]');
  return next;
}

function updateTarget(text, kind, version, file) {
  if (kind === 'lock') return setLockVersions(text, version);
  parseJson(text, file);
  return replaceOnce(text, SINGLE_VERSION, version, file);
}

function targetVersion(text, kind, file) {
  if (kind === 'lock') {
    const parsed = parseJson(text, file);
    return parsed.packages?.['']?.version ?? parsed.version;
  }
  const match = text.match(SINGLE_VERSION);
  return match ? parseJson(text, file).version ?? text.match(/version"\s*:\s*"([^"]*)"/)?.[1] : undefined;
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
    const actual = check ? targetVersion(before, target.kind, target.file) : undefined;

    if (before !== after) {
      if (check) mismatches.push({ file: target.file, actual: actual ?? 'unknown', expected: version });
      else {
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

const invokedPath = process.argv[1] ? resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  process.exitCode = main();
}
