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

function skipWhitespace(text, index) {
  while (index < text.length) {
    const code = text.charCodeAt(index);
    if (code === 0x20 || code === 0x09 || code === 0x0a || code === 0x0d) index++;
    else break;
  }
  return index;
}

function scanJsonString(text, index, label) {
  if (text[index] !== '"') throw new Error(`${label} has invalid JSON string`);
  let cursor = index + 1;
  while (cursor < text.length) {
    const char = text[cursor];
    if (char === '\\') {
      cursor += 2;
      continue;
    }
    if (char === '"') {
      const end = cursor + 1;
      return { start: index, end, value: JSON.parse(text.slice(index, end)) };
    }
    cursor++;
  }
  throw new Error(`${label} has unterminated JSON string`);
}

function skipJsonValue(text, index, label) {
  let cursor = skipWhitespace(text, index);
  const char = text[cursor];
  if (char === '"') return scanJsonString(text, cursor, label).end;
  if (char === '{') {
    cursor++;
    cursor = skipWhitespace(text, cursor);
    if (text[cursor] === '}') return cursor + 1;
    for (;;) {
      cursor = skipWhitespace(text, cursor);
      cursor = scanJsonString(text, cursor, label).end;
      cursor = skipWhitespace(text, cursor);
      if (text[cursor] !== ':') throw new Error(`${label} has invalid JSON object`);
      cursor = skipJsonValue(text, cursor + 1, label);
      cursor = skipWhitespace(text, cursor);
      if (text[cursor] === ',') {
        cursor++;
        continue;
      }
      if (text[cursor] === '}') return cursor + 1;
      throw new Error(`${label} has invalid JSON object`);
    }
  }
  if (char === '[') {
    cursor++;
    cursor = skipWhitespace(text, cursor);
    if (text[cursor] === ']') return cursor + 1;
    for (;;) {
      cursor = skipJsonValue(text, cursor, label);
      cursor = skipWhitespace(text, cursor);
      if (text[cursor] === ',') {
        cursor++;
        continue;
      }
      if (text[cursor] === ']') return cursor + 1;
      throw new Error(`${label} has invalid JSON array`);
    }
  }
  const start = cursor;
  while (cursor < text.length) {
    const current = text[cursor];
    if (current === ',' || current === '}' || current === ']' || /\s/.test(current)) break;
    cursor++;
  }
  if (cursor === start) throw new Error(`${label} has invalid JSON value`);
  return cursor;
}

function findStringValueSpan(text, keys, label) {
  function scanObject(index, depth) {
    let span = null;
    let cursor = index + 1;
    cursor = skipWhitespace(text, cursor);
    if (text[cursor] === '}') return { end: cursor + 1, span: null };
    for (;;) {
      cursor = skipWhitespace(text, cursor);
      const key = scanJsonString(text, cursor, label);
      cursor = skipWhitespace(text, key.end);
      if (text[cursor] !== ':') throw new Error(`${label} has invalid JSON object`);
      cursor = skipWhitespace(text, cursor + 1);
      if (key.value === keys[depth]) {
        if (depth === keys.length - 1) {
          if (text[cursor] === '"') {
            const value = scanJsonString(text, cursor, label);
            span = { start: value.start, end: value.end };
            cursor = value.end;
          } else {
            // A later duplicate key overrides any earlier match, matching JSON.parse.
            span = null;
            cursor = skipJsonValue(text, cursor, label);
          }
        } else if (text[cursor] === '{') {
          const child = scanObject(cursor, depth + 1);
          span = child.span;
          cursor = child.end;
        } else {
          span = null;
          cursor = skipJsonValue(text, cursor, label);
        }
      } else {
        cursor = skipJsonValue(text, cursor, label);
      }
      cursor = skipWhitespace(text, cursor);
      if (text[cursor] === ',') {
        cursor++;
        continue;
      }
      if (text[cursor] === '}') return { end: cursor + 1, span };
      throw new Error(`${label} has invalid JSON object`);
    }
  }
  const start = skipWhitespace(text, 0);
  if (text[start] !== '{') throw new Error(`${label} has no root JSON object`);
  return scanObject(start, 0).span;
}

function replaceStringSpan(text, span, version, label) {
  if (!span) throw new Error(`version field not found in ${label}`);
  return `${text.slice(0, span.start)}${JSON.stringify(version)}${text.slice(span.end)}`;
}

function setLockVersions(text, version) {
  const parsed = parseJson(text, 'package-lock.json');
  requireVersion(parsed.version, 'package-lock.json');
  if (!parsed.packages || !parsed.packages['']) {
    throw new Error('package-lock.json has no root package entry');
  }
  requireVersion(parsed.packages[''].version, 'package-lock.json root package');
  const versionSpan = findStringValueSpan(text, ['version'], 'package-lock.json');
  let next = replaceStringSpan(text, versionSpan, version, 'package-lock.json');
  const packageSpan = findStringValueSpan(next, ['packages', '', 'version'], 'package-lock.json packages[""]');
  next = replaceStringSpan(next, packageSpan, version, 'package-lock.json packages[""]');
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
