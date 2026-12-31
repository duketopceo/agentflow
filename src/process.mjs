import { execFileSync } from 'node:child_process';

// Process start-time verification shared by `agentflow stop`/`list` (cli.mjs)
// and stray-group reaping (runtime.mjs). A live pid is never proof of identity
// — pids get reused — so both callers compare the live process's start time
// against the journaled timestamp. Kept in its own module to avoid a circular
// import between cli.mjs and runtime.mjs.

// `ps -o lstart=` prints no UTC offset, so a local wall time inside a repeated
// DST hour names two instants and cannot establish identity. Ask ps for UTC
// (and the C locale, for English month names) so the value is unambiguous.
export function lstartToMs(out) {
  const ms = Date.parse(`${out.trim()} UTC`);
  if (!Number.isFinite(ms)) throw new Error(`no valid lstart: ${out}`);
  return ms;
}

// Process start time (≈ now - elapsed). Linux ps has `etimes`; macOS ps does
// not, so there fall back to `lstart`.
export function procStartMs(pid) {
  let out;
  try {
    out = execFileSync('ps', ['-o', 'etimes=', '-p', String(pid)], { encoding: 'utf8' }).trim();
    const secs = Number(out);
    if (!out || !Number.isFinite(secs)) throw new Error(`no start time for pid ${pid}`);
    return Date.now() - secs * 1000;
  } catch {
    const env = { ...process.env, TZ: 'UTC0', LC_ALL: 'C' };
    out = execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env });
    return lstartToMs(out);
  }
}
