import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, realpathSync, rmSync, writeFileSync, readFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { cacheKey } from '../src/cache.mjs';
import { runScript, fpOf, reapStrays } from '../src/runtime.mjs';
import { Journal } from '../src/journal.mjs';
import echo, { calls } from '../src/adapters/echo.mjs';
import { adapters } from '../src/adapters/index.mjs';
import { spawnAgent } from '../src/adapters/base.mjs';
import { procIdentity } from '../src/process.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

function fixture() {
  const dir = mkdtempSync(join(tmpdir(), 'af-rt-'));
  const scriptPath = join(dir, 'w.mjs');
  const lines = [];
  const cleanup = () => rmSync(dir, { recursive: true, force: true });
  return {
    dir,
    lines,
    cleanup,
    writeScript(src) { writeFileSync(scriptPath, src); return scriptPath; },
    async run(extra = {}) {
      calls.length = 0;
      return runScript({
        scriptPath, adapter: echo, cwd: dir, concurrency: 2,
        err: (s) => lines.push(s), ...extra,
      });
    },
    lastResult() {
      const line = lines.findLast((l) => l.includes('RESULT:'));
      return line ? JSON.parse(line.split('RESULT:')[1]) : undefined;
    },
  };
}

test('happy path: 5 parallel agent() calls complete in order', async () => {
  const f = fixture();
  try {
    f.writeScript(`export const meta = { name: 't' };
const r = await parallel([0,1,2,3,4].map(i => () => agent('do '+i, {label:'a'+i})));
log('RESULT:' + JSON.stringify(r));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    const r = f.lastResult();
    assert.equal(r.length, 5);
    for (let i = 0; i < 5; i++) assert.match(r[i].text, new RegExp(`echo\\[a${i}\\]: do ${i}`));
    assert.equal(calls.length, 5);
  } finally { f.cleanup(); }
});

test('parallel() preserves null slots on failure', async () => {
  const f = fixture();
  try {
    process.env.AGENTFLOW_ECHO_FAIL = 'bad';
    f.writeScript(`const r = await parallel([
  () => agent('one', {label:'ok1'}),
  () => agent('two', {label:'bad-1'}),
  () => agent('three', {label:'ok2'}),
]);
log('RESULT:' + JSON.stringify(r));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    const r = f.lastResult();
    assert.equal(r.length, 3);
    assert.match(r[0].text, /ok1/);
    assert.equal(r[1], null);
    assert.match(r[2].text, /ok2/);
  } finally { delete process.env.AGENTFLOW_ECHO_FAIL; f.cleanup(); }
});

test('pipeline() runs stages per item, null short-circuits', async () => {
  const f = fixture();
  try {
    f.writeScript(`const r = await pipeline(['x','y'],
  async (v) => agent('stage1 '+v, {label:'s1-'+v}),
  async (prev) => agent('stage2 '+prev.text.slice(0,20), {label:'s2-'+v0(prev)}),
);
function v0(p){ return p.text.includes('x') ? 'x' : 'y'; }
log('RESULT:' + JSON.stringify(r.map(x => x && x.text)));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    const r = f.lastResult();
    assert.equal(r.length, 2);
    assert.match(r[0], /echo\[s2-x\]/);
    assert.match(r[1], /echo\[s2-y\]/);
  } finally { f.cleanup(); }
});

test('schema option returns parsed json; parse failure returns null', async () => {
  const f = fixture();
  try {
    f.writeScript(`const ok = await agent('structured', {label:'s', schema:{type:'object'}});
const bad = await agent('structured', {label:'bad-schema', schema:{type:'object'}});
log('RESULT:' + JSON.stringify({ok: ok && ok.json, bad}));`);
    process.env.AGENTFLOW_ECHO_FAIL = 'bad-schema'; // simulate unparseable via adapter failure
    const res = await f.run();
    assert.equal(res.code, 0);
    const r = f.lastResult();
    assert.deepEqual(r.ok, { echo: 's' });
    assert.equal(r.bad, null);
  } finally { delete process.env.AGENTFLOW_ECHO_FAIL; f.cleanup(); }
});

test('timeout returns null and journals timedOut', async () => {
  const f = fixture();
  try {
    process.env.AGENTFLOW_ECHO_SLOW = '200';
    f.writeScript(`const r = await agent('slow', {label:'slow', timeout: 50});
log('RESULT:' + JSON.stringify(r));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.equal(f.lastResult(), null);
    const loaded = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.equal(loaded.settled.get(0).error.timedOut, true);
  } finally { delete process.env.AGENTFLOW_ECHO_SLOW; f.cleanup(); }
});

test('permission denial is distinguished in journal error', async () => {
  const f = fixture();
  try {
    process.env.AGENTFLOW_ECHO_DENY = 'deny';
    f.writeScript(`const r = await agent('x', {label:'deny-1'});
log('RESULT:' + JSON.stringify(r));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.equal(f.lastResult(), null);
    const loaded = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.equal(loaded.settled.get(0).error.permissionDenied, true);
  } finally { delete process.env.AGENTFLOW_ECHO_DENY; f.cleanup(); }
});

test('unknown agent() options warn but do not fail', async () => {
  const f = fixture();
  try {
    f.writeScript(`const r = await agent('x', {label:'a', bogusOpt: 1});
log('RESULT:' + JSON.stringify(r !== null));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.equal(f.lastResult(), true);
    assert.ok(f.lines.some((l) => l.includes("unknown agent() option 'bogusOpt'")));
  } finally { f.cleanup(); }
});

test('syntax error fails cleanly naming the script', async () => {
  const f = fixture();
  try {
    f.writeScript('const = = 3;');
    const res = await f.run();
    assert.equal(res.code, 1);
    assert.ok(f.lines.some((l) => l.includes('syntax error') && l.includes('w.mjs')));
  } finally { f.cleanup(); }
});

test('resume replays settled calls without respawning', async () => {
  const f = fixture();
  try {
    const scriptPath = f.writeScript(`const r = await parallel([0,1,2].map(i => () => agent('do '+i, {label:'a'+i})));
log('RESULT:' + JSON.stringify(r.map(x => x && x.text)));`);
    // Seed a journal as if call 0 settled in a prior run.
    const prior = Journal.create(f.dir, { runId: 'run-x', script: 'w.mjs', harness: 'echo' });
    prior.append({ type: 'agent', i: 0, label: 'a0', ok: true, result: { text: 'CACHED-0', json: null } });
    prior.append({ type: 'run-end', reason: 'interrupted' });

    calls.length = 0;
    const res = await runScript({ scriptPath, adapter: echo, cwd: f.dir, concurrency: 2, resumeId: 'run-x', err: (s) => f.lines.push(s) });
    assert.equal(res.code, 0);
    const r = f.lastResult();
    assert.equal(r[0], 'CACHED-0'); // replayed, not respawned
    assert.equal(calls.length, 2); // only i=1,2 executed
    assert.match(r[1], /echo\[a1\]/);
  } finally { f.cleanup(); }
});

test('resume guard: unchanged script replays by fingerprint — zero calls', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('do 0', {label:'a0'});
const b = await agent('do 1', {label:'a1'});
log('RESULT:' + JSON.stringify([a.text, b.text]));`);
    const r1 = await f.run();
    assert.equal(r1.code, 0);
    // Journal records carry real fps now — an identical script replays fully.
    const res = await f.run({ resumeId: r1.runId });
    assert.equal(res.code, 0);
    assert.equal(calls.length, 0);
    assert.match(f.lastResult()[0], /echo\[a0\]: do 0/);
  } finally { f.cleanup(); }
});

test('resume guard: a changed prompt re-executes that call only', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('do 0', {label:'a0'});
const b = await agent('do 1', {label:'a1'});
log('RESULT:' + JSON.stringify([a.text, b.text]));`);
    const r1 = await f.run();
    assert.equal(r1.code, 0);
    f.writeScript(`const a = await agent('do 0', {label:'a0'});
const b = await agent('EDITED 1', {label:'a1'});
log('RESULT:' + JSON.stringify([a.text, b.text]));`);
    const res = await f.run({ resumeId: r1.runId });
    assert.equal(res.code, 0);
    assert.equal(calls.length, 1); // only the changed call ran
    const r = f.lastResult();
    assert.match(r[0], /echo\[a0\]: do 0/);       // replayed
    assert.match(r[1], /echo\[a1\]: EDITED 1/);   // fresh result, not stale
    assert.ok(f.lines.some((l) => l.includes('replay miss [1]')));
    // The stale record is overwritten — a second resume replays the new one.
    const loaded = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.match(loaded.settled.get(1).result.text, /EDITED 1/);
    assert.ok(loaded.settled.get(1).fp);
  } finally { f.cleanup(); }
});

test('resume guard: label-only or timeout-only edits still replay', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('do 0', {label:'a0', timeout: 1000});
log('RESULT:' + JSON.stringify(a.text));`);
    const r1 = await f.run();
    assert.equal(r1.code, 0);
    // label/timeout are display + execution policy — not fp inputs.
    f.writeScript(`const a = await agent('do 0', {label:'renamed', timeout: 9999});
log('RESULT:' + JSON.stringify(a.text));`);
    const res = await f.run({ resumeId: r1.runId });
    assert.equal(res.code, 0);
    assert.equal(calls.length, 0);
    assert.match(f.lastResult(), /echo\[a0\]: do 0/);
  } finally { f.cleanup(); }
});

test('resume under a different harness re-executes and warns', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('do 0', {label:'a0'});
log('RESULT:' + JSON.stringify(a.text));`);
    // Seed a journal as a 'devin' run: the settled record's fp was computed
    // under that harness, so an echo resume cannot replay it.
    const prior = Journal.create(f.dir, { runId: 'run-xh', script: 'w.mjs', harness: 'devin' });
    prior.append({ type: 'agent', i: 0, label: 'a0', ok: true, result: { text: 'DEVIN-RESULT', json: null }, fp: fpOf('devin', { prompt: 'do 0' }) });
    prior.append({ type: 'run-end', reason: 'interrupted' });
    const res = await runScript({ scriptPath: join(f.dir, 'w.mjs'), adapter: echo, cwd: f.dir, resumeId: 'run-xh', err: (s) => f.lines.push(s) });
    assert.equal(res.code, 0);
    assert.equal(calls.length, 1); // fp includes harness — nothing replays
    assert.match(f.lastResult(), /echo\[a0\]: do 0/);
    assert.ok(f.lines.some((l) => l.includes("journal is a 'devin' run")));
    assert.ok(f.lines.some((l) => l.includes('replay miss [0]')));
  } finally { f.cleanup(); }
});

test('per-call harness opt routes the call through that adapter', async () => {
  const f = fixture();
  const echo2 = { ...echo, name: 'echo2' };
  adapters.echo2 = echo2;
  try {
    f.writeScript(`const a = await agent('do 0', {label:'a0', harness:'echo2'});
const b = await agent('do 1', {label:'a1'});
log('RESULT:' + JSON.stringify([a.text, b.text]));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.equal(calls.length, 2);
    const loaded = Journal.load(Journal.pathFor(f.dir, res.runId));
    const recs = [...loaded.settled.values()];
    assert.equal(recs[0].harness, 'echo2');   // journaled per-call override
    assert.equal(recs[0].fp, fpOf('echo2', { prompt: 'do 0', label: 'a0', harness: 'echo2' }));
    assert.equal(recs[1].harness, null);      // run-level harness untouched
  } finally { delete adapters.echo2; f.cleanup(); }
});

test('per-call harness with an unknown name settles null, not a crash', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('do 0', {label:'a0', harness:'nope-harness'});
log('RESULT:' + JSON.stringify(a));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.equal(calls.length, 0);            // never reached an adapter
    assert.equal(f.lastResult(), null);
    assert.ok(f.lines.some((l) => l.includes("unknown harness 'nope-harness'")));
  } finally { f.cleanup(); }
});

test('script return value is captured and journaled on run-end', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('do 0', {label:'a0'});
return { summary: 'done', seen: a.text };`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.deepEqual(res.result, { summary: 'done', seen: 'echo[a0]: do 0' });
    const loaded = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.equal(loaded.ended.reason, 'ok');
    assert.deepEqual(loaded.ended.result, { summary: 'done', seen: 'echo[a0]: do 0' });
  } finally { f.cleanup(); }
});

test('unserializable return value degrades to a repr, not a journal failure', async () => {
  const f = fixture();
  try {
    f.writeScript(`return { n: 42n };`);
    const res = await f.run();
    assert.equal(res.code, 0);
    const loaded = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.equal(loaded.ended.result.unserializable, true);
  } finally { f.cleanup(); }
});

test("process.exit(2) inside a script ends the script — never the runner", async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('first', {label:'a0'});
process.exit(2);
await agent('never', {label:'a1'});`);
    const res = await f.run();
    assert.equal(res.code, 2);            // script's exit code, honored
    assert.equal(calls.length, 1);        // code after exit() never ran
    const loaded = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.equal(loaded.ended.reason, 'error');
    assert.ok(f.lines.some((l) => l.includes('exited 2 (process.exit)')));
  } finally { f.cleanup(); }
});

test('process.exit(0) inside a script ends ok', async () => {
  const f = fixture();
  try {
    f.writeScript(`process.exit(0);`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.equal(Journal.load(Journal.pathFor(f.dir, res.runId)).ended.reason, 'ok');
  } finally { f.cleanup(); }
});

test('resume with unknown run-id fails cleanly', async () => {
  const f = fixture();
  try {
    const scriptPath = f.writeScript('await agent("x");');
    const res = await runScript({ scriptPath, adapter: echo, cwd: f.dir, resumeId: 'nope', err: (s) => f.lines.push(s) });
    assert.equal(res.code, 1);
    assert.ok(f.lines.some((l) => l.includes("no journal for run 'nope'")));
  } finally { f.cleanup(); }
});

test('meta extraction: nested braces, braces in strings, unterminated fails clean', async () => {
  const f = fixture();
  try {
    f.writeScript(`export const meta = { name: 'n{a}b', nested: { deep: { x: 1 } }, list: [1,2] };
log('RESULT:' + JSON.stringify(meta));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.deepEqual(f.lastResult(), { name: 'n{a}b', nested: { deep: { x: 1 } }, list: [1, 2] });
  } finally { f.cleanup(); }

  const g = fixture();
  try {
    g.writeScript('export const meta = { name: "x" ;\nawait agent("x");');
    const res = await g.run();
    assert.equal(res.code, 1);
    assert.ok(g.lines.some((l) => l.includes('meta')));
  } finally { g.cleanup(); }
});

test('missing binary returns null with error, not a crash', async () => {
  const fake = {
    name: 'fake', bin: 'agentflow-no-such-bin-xyz',
    requiredFlags: [], permissionDeniedPatterns: [],
    buildArgv: (s) => ['agentflow-no-such-bin-xyz', '-p', s.prompt],
    parse: (r) => ({ text: r.stdout, json: null }),
  };
  const r = await spawnAgent(fake, { prompt: 'hi', label: 't' });
  assert.equal(r.ok, false);
  assert.match(r.error.message, /spawn failed|ENOENT/);
});

test('SIGINT: queued calls never start, settled journaled, run resumable', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'af-sig-'));
  try {
    writeFileSync(join(dir, 'w.mjs'), `log('boot');
const r = await parallel([0,1,2,3,4,5].map(i => () => agent('do '+i, {label:'s'+i})));
log('RESULT:' + JSON.stringify(r.map(x => x && x.text)));`);
    const bin = join(ROOT, 'bin/agentflow');
    const env = { ...process.env, AGENTFLOW_ECHO_SLOW: '800' };
    const child = spawn(process.execPath, [bin, 'run', 'w.mjs', '--harness', 'echo', '--concurrency', '2'], { cwd: dir, env });
    let stderr = '';
    child.stderr.on('data', (d) => { stderr += d; });
    // Readiness barrier: signal only after the script body starts, or node
    // boot on a loaded runner can land SIGINT before the handler registers
    // (flake: exit null) or with zero calls in flight (vacuous green).
    await new Promise((resolve, reject) => {
      const deadline = Date.now() + 15000;
      const iv = setInterval(() => {
        if (stderr.includes('boot')) { clearInterval(iv); resolve(); }
        else if (Date.now() > deadline) { clearInterval(iv); reject(new Error('child never reached boot marker')); }
      }, 20);
    });
    await new Promise((r) => setTimeout(r, 100)); // let the 2 pool slots fill
    child.kill('SIGINT');
    const code = await new Promise((r) => child.on('close', r));
    assert.equal(code, 130);

    const runs = Journal.list(dir);
    assert.equal(runs.length, 1);
    const loaded = Journal.load(Journal.pathFor(dir, runs[0].runId));
    assert.equal(loaded.ended.reason, 'interrupted');
    const settledLabels = [...loaded.settled.values()].map((v) => v.label).sort();
    // At most the 2 in-flight slots may settle; queued calls must never start.
    // >=1 keeps the test non-vacuous: the drain must have journaled real work.
    assert.ok(settledLabels.length >= 1 && settledLabels.length <= 2, `expected 1-2 settled, got ${settledLabels}`);
    assert.ok(settledLabels.every((l) => l === 's0' || l === 's1'), `settled=${settledLabels}`);

    // Resume completes the remaining calls.
    const child2 = spawn(process.execPath, [bin, 'run', 'w.mjs', '--harness', 'echo', '--resume', runs[0].runId], { cwd: dir, env: { ...process.env } });
    let stderr2 = '';
    child2.stderr.on('data', (d) => { stderr2 += d; });
    const code2 = await new Promise((r) => child2.on('close', r));
    assert.equal(code2, 0);
    const resLine = stderr2.split('\n').find((l) => l.includes('RESULT:'));
    const results = JSON.parse(resLine.split('RESULT:')[1]);
    assert.equal(results.length, 6);
    assert.ok(results.every((x) => typeof x === 'string'));
    if (settledLabels.length) assert.match(stderr2, /replay s0/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('cache: identical calls memoize across reruns without spawning', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('same prompt', {label:'a'});
const b = await agent('same prompt', {label:'b'});
log('R:' + a.text + '|' + b.text);`);
    await f.run({ cache: true });
    // Sequential identical calls: second is a cache hit — only 1 spawn, 1 cache file.
    assert.equal(calls.length, 1);
    assert.ok(f.lines.some((l) => l.includes('b -> cache')));

    // New run (new runId): both calls hit the content-keyed cache.
    const before = f.lines.length;
    await f.run({ cache: true });
    assert.equal(calls.length, 0);
    assert.equal(f.lines.slice(before).filter((l) => l.includes('-> cache')).length, 2);

    // Without --cache, the same script re-executes both calls.
    await f.run({ cache: false });
    assert.equal(calls.length, 2);
  } finally {
    f.cleanup();
  }
});

test('cache: reasoningEffort, worktree and per-call harness are part of the key', async () => {
  const f = fixture();
  try {
    const run = async (opts) => {
      f.writeScript(`await agent('same', {label:'a'${opts}});`);
      await f.run({ cache: true });
      return calls.length;
    };
    assert.equal(await run(''), 1);
    assert.equal(await run(", reasoningEffort:'low'"), 1);
    assert.equal(await run(", reasoningEffort:'high'"), 1);
    assert.equal(await run(", worktree:true"), 1);
    assert.equal(await run(", reasoningEffort:'high'"), 0);
  } finally {
    f.cleanup();
  }
});

test('cache keys for calls without the new fields are unchanged', () => {
  const spec = { prompt: 'p', model: 'm', cwd: '/c' };
  const old = createHash('sha256').update(JSON.stringify(['echo', 'm', null, null, '/c', null, 'p'])).digest('hex').slice(0, 32);
  assert.equal(cacheKey('echo', spec), old);
});

test('cache: entries from earlier versions are not reused, and --resume still replays', async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('q', {label:'a'});
log('RESULT:' + JSON.stringify(a.text));`);
    const first = await f.run({ cache: true });
    const dir = join(f.dir, '.agentflow', 'cache');
    const [name] = readdirSync(dir);
    const legacy = JSON.stringify({ result: { text: 'other harness', json: null }, at: new Date().toISOString() });

    writeFileSync(join(dir, name), legacy);
    await f.run({ cache: true });
    assert.equal(calls.length, 1);
    assert.match(f.lastResult(), /^echo\[a\]/);
    // The re-run replaced the entry, so the next one hits it.
    await f.run({ cache: true });
    assert.equal(calls.length, 0);

    writeFileSync(join(dir, name), legacy);
    await f.run({ cache: true, resumeId: first.runId });
    assert.equal(calls.length, 0);
    assert.match(f.lastResult(), /^echo\[a\]/);
  } finally {
    f.cleanup();
  }
});

test('nondeterministic calls are blocked at runtime by default', async () => {
  const f = fixture();
  try {
    f.writeScript(`const t = Date.now();
await agent('x', {label:'a'});`);
    const res = await f.run(); // default: deterministic enforcement
    assert.equal(res.code, 1);
    assert.equal(calls.length, 0); // blocked before spawn
    assert.ok(f.lines.some((l) => l.includes('Date.now') && l.includes('nondeterministic')));

    f.writeScript(`const r = Math.random();
await agent('x', {label:'a'});`);
    f.lines.length = 0;
    const resMath = await f.run();
    assert.equal(resMath.code, 1);
    assert.equal(calls.length, 0);
    assert.ok(f.lines.some((l) => l.includes('Math.random') && l.includes('nondeterministic')));

    // --allow-nondeterminism lets it run.
    f.writeScript(`const t = Date.now();
const r = Math.random();
await agent('x', {label:'a'});
log('ok');`);
    calls.length = 0;
    f.lines.length = 0;
    const res2 = await f.run({ allowNondeterminism: true });
    assert.equal(res2.code, 0);
    assert.equal(calls.length, 1);
  } finally {
    f.cleanup();
  }
});

test('deterministic Date/crypto usage passes; nondeterministic forms are blocked', async () => {
  const f = fixture();
  try {
    // explicit-arg new Date is deterministic and allowed
    f.writeScript(`const d = new Date('2020-01-01');
await agent('x', {label:'a'});`);
    const res = await f.run();
    assert.equal(res.code, 0);

    // new Date() with no args is nondeterministic
    f.writeScript(`const d = new Date();
await agent('x', {label:'b'});`);
    f.lines.length = 0;
    const res2 = await f.run();
    assert.equal(res2.code, 1);
    assert.ok(f.lines.some((l) => l.includes('new Date()') && l.includes('nondeterministic')));

    // crypto.randomUUID is nondeterministic
    f.writeScript(`const id = crypto.randomUUID();
await agent('x', {label:'c'});`);
    f.lines.length = 0;
    const res3 = await f.run();
    assert.equal(res3.code, 1);
    assert.ok(f.lines.some((l) => l.includes('randomUUID') && l.includes('nondeterministic')));

    // deterministic string literal is fine
    f.writeScript(`const stamped = 'new Date is fine as a string';
const fixed = await agent('x', {label:'d'});
log('done');`);
    f.lines.length = 0;
    const res4 = await f.run();
    assert.equal(res4.code, 0);
    assert.ok(!f.lines.some((l) => l.includes('nondeterministic')));

    // scripts may declare their own Date/Math/crypto locals without clashing
    // with the shim parameters.
    f.writeScript(`const Date = (arg) => 'custom:' + arg;
const Math = { random: () => 0.5 };
const crypto = { randomUUID: () => 'fixed-uuid' };
const d = Date('x');
const r = Math.random();
const id = crypto.randomUUID();
const a = await agent('x', {label:'e'});
log('RESULT:' + JSON.stringify({d, r, id}));`);
    f.lines.length = 0;
    calls.length = 0;
    const res5 = await f.run();
    assert.equal(res5.code, 0);
    assert.equal(calls.length, 1);
    assert.deepEqual(f.lastResult(), { d: 'custom:x', r: 0.5, id: 'fixed-uuid' });
  } finally {
    f.cleanup();
  }
});

test('maxAgents: cap aborts the run with a clear error', async () => {
  const f = fixture();
  try {
    f.writeScript(`await parallel([1,2,3,4,5].map(n => () => agent('p'+n, {label:'a'+n})));
log('never');`);
    const res = await f.run({ maxAgents: 3 });
    assert.equal(res.code, 1);
    assert.ok(f.lines.some((l) => l.includes('cap exceeded')));
    assert.ok(calls.length <= 3);
    // Default 1000 unaffected by small runs
    const res2 = await f.run();
    assert.equal(res2.code, 0);
    assert.equal(calls.length, 5);
  } finally {
    f.cleanup();
  }
});

test('retries: transient flake recovers within cap; per-call and run defaults', async () => {
  const f = fixture();
  try {
    process.env.AGENTFLOW_ECHO_FLAKY = 'flaky';
    f.writeScript(`const a = await agent('x', {label:'flaky-a'});
const b = await agent('y', {label:'solid-b'});
log('RESULT:' + JSON.stringify({R: (a?.text ? 'ok' : 'null') + '|' + (b?.text ? 'ok' : 'null')}));`);
    // Run-level retries=1: flaky-a fails once, retries, succeeds.
    const res = await f.run({ retries: 1, sleep: async () => {} });
    assert.equal(res.code, 0);
    assert.ok(f.lines.some((l) => l.includes('flaky-a retry 1/1')));
    assert.equal(f.lastResult().R, 'ok|ok');
    assert.equal(calls.length, 3); // flaky×2 + solid×1

    // No retries (default): flaky is now spent; use permanent FAIL for the null path.
    delete process.env.AGENTFLOW_ECHO_FLAKY;
    process.env.AGENTFLOW_ECHO_FAIL = 'doomed';
    f.writeScript(`const a = await agent('x', {label:'doomed-a'});
log('done');`);
    calls.length = 0;
    await f.run();
    assert.equal(calls.length, 1); // no retry

    // Permanent failure WITH retries=2: 3 attempts, still null.
    calls.length = 0;
    await f.run({ retries: 2, sleep: async () => {} });
    assert.equal(calls.length, 3);

    // Per-call override beats run default: retries:0 inside agent() with run retries=5.
    calls.length = 0;
    f.writeScript(`await agent('x', {label:'doomed-b', retries:0});`);
    await f.run({ retries: 5, sleep: async () => {} });
    assert.equal(calls.length, 1);
  } finally {
    delete process.env.AGENTFLOW_ECHO_FLAKY;
    delete process.env.AGENTFLOW_ECHO_FAIL;
    f.cleanup();
  }
});

test('schema: parse/validation failures repair-retry up to schemaRetries, then null with schema error', async () => {
  const f = fixture();
  try {
    // Flaky JSON: first call returns unparseable text, second returns valid.
    process.env.AGENTFLOW_ECHO_SCHEMA_FLAKY = 'sflaky';
    f.writeScript(`const r = await agent('x', {label:'sflaky', schema:{type:'object'}});
log('RESULT:' + JSON.stringify(r?.json));`);
    calls.length = 0;
    const res = await f.run({ schemaRetries: 1 });
    assert.equal(res.code, 0);
    assert.equal(calls.length, 2); // bad then good
    assert.deepEqual(f.lastResult(), { echo: 'sflaky' });
    assert.ok(f.lines.some((l) => l.includes('sflaky schema retry 1/1')));

    // Validation failure: parse succeeds but missing required field.
    delete process.env.AGENTFLOW_ECHO_SCHEMA_FLAKY;
    process.env.AGENTFLOW_ECHO_SCHEMA_BAD = 'sbad';
    f.writeScript(`const r = await agent('x', {label:'sbad', schema:{type:'object', required:['name']}});
log('done');`);
    f.lines.length = 0;
    calls.length = 0;
    const res2 = await f.run({ schemaRetries: 1 });
    assert.equal(res2.code, 0);
    assert.equal(calls.length, 2); // 1 + 1 retry
    assert.ok(f.lines.some((l) => l.includes('schema:') && l.includes('name')));
  } finally {
    delete process.env.AGENTFLOW_ECHO_SCHEMA_FLAKY;
    delete process.env.AGENTFLOW_ECHO_SCHEMA_BAD;
    f.cleanup();
  }
});

test("worktree 'auto': call runs in a provisioned git worktree, journaled", async () => {
  // realpath: git rev-parse --show-toplevel returns the physical path, which on
  // macOS is /private/var/... while tmpdir() reports the symlinked /var/....
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'af-wt-')));
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['-C', dir, 'config', 'user.email', 't@t']);
    execFileSync('git', ['-C', dir, 'config', 'user.name', 't']);
    writeFileSync(join(dir, '.gitignore'), '.agentflow/\n');
    writeFileSync(join(dir, 'f.txt'), 'x');
    execFileSync('git', ['-C', dir, 'add', '.']);
    execFileSync('git', ['-C', dir, 'commit', '-qm', 'init']);
    writeFileSync(join(dir, 'w.mjs'), `const r = await parallel([0,1].map(i => () => agent('do '+i, {label:'w'+i, worktree:'auto'})));
log('R:' + r.filter(Boolean).length);`);
    calls.length = 0;
    const res = await runScript({ scriptPath: join(dir, 'w.mjs'), adapter: echo, cwd: dir, concurrency: 2, err: () => {} });
    assert.equal(res.code, 0);
    const wtRoot = join(dir, '.agentflow', 'worktrees');
    // Two calls, two distinct checkouts under .agentflow/worktrees/, and the
    // adapter never saw the literal 'auto' (KTD3) — spec.cwd was swapped in.
    assert.equal(calls.length, 2);
    for (const c of calls) {
      assert.ok(c.cwd.startsWith(wtRoot), `cwd ${c.cwd} not under ${wtRoot}`);
      assert.equal(c.worktree, undefined);
      assert.equal(execFileSync('git', ['-C', c.cwd, 'status', '--porcelain'], { encoding: 'utf8' }).trim(), '');
      assert.ok(existsSync(join(c.cwd, 'f.txt')));
    }
    assert.notEqual(calls[0].cwd, calls[1].cwd);
    const meta = Journal.load(Journal.pathFor(dir, res.runId));
    assert.equal(meta.worktrees.length, 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// A git fixture for the worktree resume tests: repo + seeded journal naming
// a deterministic run-id, like an interrupted prior attempt left behind.
function wtFixture() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'af-wtr-')));
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['-C', dir, 'config', 'user.email', 't@t']);
  execFileSync('git', ['-C', dir, 'config', 'user.name', 't']);
  writeFileSync(join(dir, '.gitignore'), '.agentflow/\n');
  writeFileSync(join(dir, 'f.txt'), 'x');
  execFileSync('git', ['-C', dir, 'add', '.']);
  execFileSync('git', ['-C', dir, 'commit', '-qm', 'init']);
  writeFileSync(join(dir, 'w.mjs'), `const r = await agent('x', {label:'w0', worktree:'auto'});
log('RESULT:' + JSON.stringify(r && r.text));`);
  const runId = 'resume-wt-1';
  const wt = join(dir, '.agentflow', 'worktrees', `${runId}-0`);
  const journal = join(dir, '.agentflow', 'runs', `${runId}.jsonl`);
  const seed = (recs) => {
    mkdirSync(join(dir, '.agentflow', 'runs'), { recursive: true });
    writeFileSync(journal, recs.map((r) => JSON.stringify(r)).join('\n') + '\n');
  };
  return { dir, runId, wt, seed, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

test("worktree 'auto': --resume reuses the prior attempt's worktree", async () => {
  const f = wtFixture();
  try {
    // The interrupted attempt provisioned a real worktree + journaled it but
    // crashed before the call settled — resume must reuse, not re-add.
    execFileSync('git', ['-C', f.dir, 'worktree', 'add', '--detach', f.wt, 'HEAD']);
    f.seed([
      { type: 'run-start', runId: f.runId, script: 'w.mjs', harness: 'echo', pid: 999999, at: new Date().toISOString() },
      { type: 'worktree', i: 0, label: 'w0', path: f.wt, root: f.dir, at: new Date().toISOString() },
    ]);
    calls.length = 0;
    const res = await runScript({ scriptPath: join(f.dir, 'w.mjs'), adapter: echo, cwd: f.dir, resumeId: f.runId, err: () => {} });
    assert.equal(res.code, 0);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].cwd, f.wt); // same checkout, not a re-provisioned one
    const meta = Journal.load(join(f.dir, '.agentflow', 'runs', `${f.runId}.jsonl`));
    assert.equal(meta.worktrees.length, 1); // reuse journals no duplicate record
    assert.equal(meta.settled.get(0).ok, true);
  } finally { f.cleanup(); }
});

test("worktree 'auto': --resume reclaims a stale non-worktree dir and re-provisions", async () => {
  const f = wtFixture();
  try {
    // Prior attempt died between mkdir and `git worktree add`: dir exists but
    // is not a worktree. Resume must clear it and provision cleanly.
    mkdirSync(f.wt, { recursive: true });
    writeFileSync(join(f.wt, 'junk.txt'), 'x');
    f.seed([{ type: 'run-start', runId: f.runId, script: 'w.mjs', harness: 'echo', pid: 999999, at: new Date().toISOString() }]);
    calls.length = 0;
    const res = await runScript({ scriptPath: join(f.dir, 'w.mjs'), adapter: echo, cwd: f.dir, resumeId: f.runId, err: () => {} });
    assert.equal(res.code, 0);
    assert.equal(calls[0].cwd, f.wt);
    assert.ok(existsSync(join(f.wt, '.git')), 're-provisioned dir is not a worktree');
    assert.ok(!existsSync(join(f.wt, 'junk.txt')), 'stale dir not reclaimed');
  } finally { f.cleanup(); }
});

test("worktree 'auto' in a non-git cwd: call settles null, run continues", async () => {
  const f = fixture();
  try {
    f.writeScript(`const a = await agent('x', {label:'ng', worktree:'auto'});
const b = await agent('y', {label:'fine'});
log('RESULT:' + JSON.stringify((a === null ? 'null' : 'x') + '|' + b.text));`);
    const res = await f.run();
    assert.equal(res.code, 0);
    assert.ok(f.lastResult().startsWith('null|echo[fine]'));
    assert.ok(f.lines.some((l) => l.includes('worktree:') && l.includes('null')));
    const meta = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.equal(meta.settled.get(0).ok, false);
    assert.match(meta.settled.get(0).error.message, /worktree:/);
  } finally { f.cleanup(); }
});

test("worktree 'true' passes through to the adapter untouched", async () => {
  const f = fixture();
  try {
    f.writeScript(`await agent('x', {label:'native', worktree:true});`);
    await f.run();
    assert.equal(calls[0].worktree, true);
    assert.equal(calls[0].cwd, f.dir);
  } finally { f.cleanup(); }
});

test('retries: permissionDenied and timeout are never retried', async () => {
  const f = fixture();
  try {
    process.env.AGENTFLOW_ECHO_DENY = 'denied';
    f.writeScript(`await agent('x', {label:'denied-a'});`);
    await f.run({ retries: 3, sleep: async () => {} });
    assert.equal(calls.length, 1);
    delete process.env.AGENTFLOW_ECHO_DENY;

    process.env.AGENTFLOW_ECHO_SLOW = '5000';
    f.writeScript(`await agent('x', {label:'slow-a', timeout:50});`);
    calls.length = 0;
    await f.run({ retries: 3, sleep: async () => {} });
    assert.equal(calls.length, 1);
  } finally {
    delete process.env.AGENTFLOW_ECHO_DENY;
    delete process.env.AGENTFLOW_ECHO_SLOW;
    f.cleanup();
  }
});

const exited = (child) => new Promise((r) => {
  if (child.exitCode !== null || child.signalCode !== null) return r(true);
  const timer = setTimeout(() => r(false), 500);
  child.once('exit', () => { clearTimeout(timer); r(true); });
});

// kill(pid, 0) still succeeds on a killed child until node reaps it, so wait
// for the exit event before calling a process a survivor.
async function reapAndWatch(rec, { command = 'sleep', args = ['30'] } = {}) {
  const child = spawn(command, args, { detached: true, stdio: ['ignore', 'pipe', 'ignore'] });
  const lines = [];
  try {
    await new Promise((r) => child.once('spawn', r));
    reapStrays(new Map([[0, { i: 0, label: 'unit', pid: child.pid, ...rec(child.pid) }]]), (s) => lines.push(s));
    return { died: await exited(child), lines, child };
  } finally {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
  }
}

function assertLeftAlone({ died, lines }) {
  assert.equal(died, false, 'process was killed');
  assert.equal(lines.length, 1, JSON.stringify(lines));
  assert.match(lines[0], /^WARNING: .*left alone.*will run again/);
}

test('reapStrays kills the journaled process, then stays silent once it is gone', async () => {
  let start;
  const { died, lines, child } = await reapAndWatch((pid) => ({ start: (start = procIdentity(pid)) }));
  assert.equal(died, true);
  assert.match(lines.join(), /reaped stray \[0\] unit/);

  const again = [];
  reapStrays(new Map([[0, { i: 0, label: 'unit', pid: child.pid, start }]]), (s) => again.push(s));
  assert.deepEqual(again, []);
});

test('reapStrays identifies a script in a spaced path behind interpreter options', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'af interp '));
  const command = join(dir, 'fake harness');
  writeFileSync(command, '#!/usr/bin/env -S node --stack-size 2000\nsetTimeout(() => {}, 30000);\n', { mode: 0o755 });
  try {
    const { died } = await reapAndWatch((pid) => ({ start: procIdentity(pid) }), { command, args: [] });
    assert.equal(died, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('reapStrays leaves a reused pid alone', async () => {
  assertLeftAlone(await reapAndWatch((pid) => ({ start: `${procIdentity(pid)}0`, bin: 'sleep', at: new Date().toISOString() })));
});

test('reapStrays leaves a record without a start identity alone, even if name and time match', async () => {
  for (const start of [undefined, null, '']) {
    assertLeftAlone(await reapAndWatch(() => ({ start, bin: 'sleep', at: new Date().toISOString() })));
  }
});

test('reapStrays warns about, and does not kill, a group whose leader has exited', async () => {
  const leader = spawn('sh', ['-c', 'sleep 30 & exit 0'], { detached: true, stdio: 'ignore' });
  const start = procIdentity(leader.pid);
  await new Promise((r) => leader.once('exit', r));
  try {
    // null/null must not count as a match: an identity that could not be read
    // at spawn proves nothing about a group that cannot be read now.
    for (const recorded of [start, null]) {
      const lines = [];
      reapStrays(new Map([[0, { i: 0, label: 'unit', pid: leader.pid, start: recorded }]]), (s) => lines.push(s));
      await new Promise((r) => setTimeout(r, 200));
      assert.doesNotThrow(() => process.kill(-leader.pid, 0));
      assert.match(lines.join(), /^WARNING: .*left alone/);
    }
  } finally {
    try { process.kill(-leader.pid, 'SIGKILL'); } catch {}
  }
});

test('the runtime journals the start identity of the harness it spawned', async () => {
  const f = fixture();
  // The harness reports its own identity, so the record is checked exactly.
  const self = `import(${JSON.stringify(new URL('../src/process.mjs', import.meta.url).href)})`
    + `.then((m) => { process.stdout.write(m.procIdentity(process.pid)); })`;
  const harness = {
    name: 'procfixture', requiredFlags: [], permissionDeniedPatterns: [],
    buildArgv: () => [process.execPath, '-e', self],
    parse: (r) => ({ text: r.stdout, json: null }),
    spawnAgent(spec) { return spawnAgent(this, spec); },
  };
  try {
    f.writeScript(`await agent('x', {label:'a'});`);
    const res = await f.run({ adapter: harness });
    // Raw lines: Journal.load drops spawn records of settled calls.
    const records = readFileSync(Journal.pathFor(f.dir, res.runId), 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const spawned = records.find((r) => r.type === 'spawn');
    const own = records.find((r) => r.type === 'agent').result.text;
    assert.ok(own, 'fixture harness reported no identity');
    assert.equal(spawned.start, own);
  } finally {
    f.cleanup();
  }
});

test('--resume warns before re-running a call whose stray it cannot prove', async () => {
  const f = fixture();
  const stray = spawn('sleep', ['30'], { detached: true, stdio: 'ignore' });
  try {
    f.writeScript(`await agent('x', {label:'a'});`);
    const first = await f.run();
    const path = Journal.pathFor(f.dir, first.runId);
    const records = readFileSync(path, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const kept = records.filter((r) => r.type === 'run-start');
    kept.push({ type: 'spawn', i: 0, label: 'a', pid: stray.pid, bin: 'sleep', at: new Date().toISOString() });
    writeFileSync(path, kept.map((r) => JSON.stringify(r)).join('\n') + '\n');

    f.lines.length = 0;
    await f.run({ resumeId: first.runId });
    assert.ok(f.lines.some((l) => l.includes('WARNING') && l.includes('will run again')), JSON.stringify(f.lines));
    assert.equal(calls.length, 1);
    assert.equal(await exited(stray), false);
  } finally {
    try { process.kill(-stray.pid, 'SIGKILL'); } catch {}
    f.cleanup();
  }
});

test('spawn records are journaled for real harness spawns only', async () => {
  const f = fixture();
  try {
    // echo is a non-process adapter: no spawn records may appear.
    f.writeScript(`await agent('x', {label:'a'});`);
    const res = await f.run();
    assert.equal(res.code, 0);
    const meta = Journal.load(Journal.pathFor(f.dir, res.runId));
    assert.equal(meta.spawns.size, 0);
    assert.equal(meta.settled.get(0).ok, true);
  } finally { f.cleanup(); }
});

test('debug spine: AGENTFLOW_DEBUG=1 writes <runId>.spine.jsonl with run/agent events', async () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'af-spine-')));
  const prev = process.env.AGENTFLOW_DEBUG;
  process.env.AGENTFLOW_DEBUG = '1';
  try {
    writeFileSync(join(dir, 'sp.mjs'), "const r = await agent('say hi', { label: 'hi' });\nlog('DONE');\n");
    const res = await runScript({ scriptPath: join(dir, 'sp.mjs'), adapter: echo, cwd: dir, err: () => {} });
    assert.equal(res.code, 0);
    const spinePath = join(Journal.dirFor(dir), 'spine', `${res.runId}.jsonl`);
    const lines = readFileSync(spinePath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    const events = lines.map((e) => e.event);
    assert.equal(events[0], 'run.start', 'first event is run.start');
    assert.ok(events.includes('agent.start'), 'agent.start present');
    const start = lines.find((e) => e.event === 'agent.start');
    assert.equal(start.label, 'hi');
    assert.ok(lines.some((e) => e.event === 'agent.settled' && e.ok === true), 'agent.settled ok recorded');
    assert.equal(lines[lines.length - 1].event, 'run.end', 'last event is run.end');
    // --resume reuses runId + spine path: seq must continue, not restart.
    await runScript({ scriptPath: join(dir, 'sp.mjs'), adapter: echo, cwd: dir, runId: res.runId, err: () => {} });
    const lines2 = readFileSync(spinePath, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
    assert.equal(lines2[lines.length].seq, lines.length + 1, 'resume continues seq');
  } finally {
    if (prev === undefined) delete process.env.AGENTFLOW_DEBUG; else process.env.AGENTFLOW_DEBUG = prev;
    rmSync(dir, { recursive: true, force: true });
  }
});
