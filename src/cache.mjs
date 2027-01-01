import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Content-addressed result memoization, distinct from --resume's positional
// replay: a cache hit survives script reordering, and reuse is explicit opt-in
// (`--cache`) since an identical prompt can intentionally want fresh results.
export function cacheKey(adapterName, spec) {
  const h = createHash('sha256');
  const parts = [adapterName, spec.model ?? null, spec.via ?? null, spec.permission ?? null, spec.cwd ?? null, spec.schema ?? null, spec.prompt];
  // Appended only when set.
  if (spec.reasoningEffort != null || spec.worktree != null) parts.push([spec.reasoningEffort ?? null, spec.worktree ?? null]);
  h.update(JSON.stringify(parts));
  return h.digest('hex').slice(0, 32);
}

// Entries before version 2 may hold another harness's result (a per-call
// override was stored under the run's harness), so they are never reused.
const ENTRY_VERSION = 2;

export function cacheDir(cwd) {
  return join(cwd, '.agentflow', 'cache');
}

export function cacheRead(cwd, key) {
  const p = join(cacheDir(cwd), `${key}.json`);
  if (!existsSync(p)) return undefined;
  try {
    const entry = JSON.parse(readFileSync(p, 'utf8'));
    return entry.v === ENTRY_VERSION ? entry.result : undefined;
  } catch {
    return undefined;
  }
}

export function cacheWrite(cwd, key, result) {
  const dir = cacheDir(cwd);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${key}.json`), JSON.stringify({ v: ENTRY_VERSION, result, at: new Date().toISOString() }));
}
