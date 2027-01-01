# Roadmap

Program plan: [docs/plans/2026-10-10-005-feat-program-roadmap-plan.md](docs/plans/2026-10-10-005-feat-program-roadmap-plan.md)
(research: [docs/research/2026-10-10-landscape.md](docs/research/2026-10-10-landscape.md)).
Each unit there carries status, evidence, dependencies, verification, difficulty,
feasibility and a simpler alternative.

## Program units (U1–U15)

| Item | Status | Notes |
|---|---|---|
| U1 land M5 deterministic suite + CI | Done | Now · easy · PR #7 (2026-10-11) |
| U2 land M6 ops parity: stop / clean / `worktree:'auto'` | Done | Now · medium · PR #8 (2026-10-11) |
| U3 resume replay guard: reject stale results when a prompt changed | Done | Now · medium · PR #46 (2026-10-23) |
| U4 script-contract parity with Claude workflows (`return`, structured `args`) | Done | Now · medium · PR #47 (2026-10-23) |
| U5 distribution: npm decision, verified install paths | Done | Now · easy · PR #9, #28–#30, #41 (`@lukedaduke/agentflow`, OIDC trusted publisher) |
| U6 determinism enforced at runtime | Done | Next · easy · PR #48 (2026-10-24) |
| U7 validated structured output | Done | Next · medium · PR #49 (2026-10-24) |
| U8 per-agent usage in the journal | Done | Next · medium · PR #17, #36 |
| U9 workflow library from documented patterns | Done | Next · easy · PR #51 (`audit`/`migrate` + `cwd` global) |
| U10 single source for plugin manifests | Done | Next · easy · `scripts/sync-manifests.mjs` + `tests/manifests.test.mjs` |
| U11 refresh dated research docs | Done | Next · easy · PR #50 (2026-10-24) |
| U12 terminal progress view (`agentflow watch`) | Done | Later · medium · PR #14, #18, #35, #42, #44 |
| U13 OpenRouter batch adapter | Done | Later · hard · PR #11 (2026-10-11) — shipped |
| U14 programmatic API | Candidate | Later · easy · `runScript` exported, no stable package `exports` surface yet |
| U15 workflow auto-optimisation | Candidate | Later · hard · research only |

## Post-program plans & shipped milestones

- [x] OpenAI + Anthropic direct-API batch adapters — [plan](docs/plans/2026-10-11-002-feat-openai-anthropic-batch-plan.md) (PR #16)
- [x] Perplexity adapter: grounded answers + async sonar batch (PR #12)
- [x] OpenCode v2 plugin port: dual-version plugin package — [plan](docs/plans/2026-10-11-003-feat-opencode-dual-version-plugin-plan.md) (PR #19)
- [x] `omaseal://` keyring references for OpenRouter (PR #20)
- [x] `agentflow mcp` stdio server + multi-harness distribution — [plan](docs/plans/2026-10-11-004-feat-mcp-server-distribution-plan.md) (PR #21, #23–#26, #31)
- [x] Relicensed to AGPL-3.0-only (PR #22)
- [x] Idempotent project initialization (PR #34)
- [x] First-party Hermes adapter (PR #45)
- [x] Journal resume, output decoding, CLI flags, and run teardown hardening (PR #43)
- [x] Autonomous-runs study (Symphony + AX → ADR) — [plan](docs/plans/2026-10-19-002-eval-autonomous-runs-symphony-ax-plan.md) (PR #52)
- [x] Adopt `agent-task-queue` for serializing expensive ops — [plan](docs/plans/2026-10-19-001-feat-agent-task-queue-plan.md) (PR #53)
- [x] `govern()` policy-interception eval & verdict — [plan](docs/plans/2026-10-19-004-eval-policy-interception-govern-plan.md) (PR #54)
- [x] Worker sandboxing decision (`srt` now; smokescreen/OpenShell deferred) — [plan](docs/plans/2026-10-19-003-eval-worker-sandboxing-plan.md) (PR #55)
- [x] Per-call harness opt + pgid reaping + ops fixes (PR #56)
- [x] Debug spine (`AGENTFLOW_DEBUG=1`) + macOS-compatible stop/detach fixes (PR #59)

v0.3.0 release prep is staged at version 0.3.0: manifest version sync, changelog, status docs, macOS `reapStrays` fix, and macOS CI. Tag and npm publication remain pending.

## Active plan: chronological parallel build

Plan: [docs/plans/2026-10-24-001-feat-chronological-parallel-build-plan.md](docs/plans/2026-10-24-001-feat-chronological-parallel-build-plan.md)

- [ ] Fan out Unity-side units (U7/U8) in `reactor-sim-build.mjs` using `worktree: 'auto'`
- [ ] First-class dependency graph (`meta.deps`) in workflow scripts (candidate)
- [ ] Local-time display in `watch`, `status`, and run-ids

## Earlier plans (design history)

- [x] `docs/plans/2026-10-08-001-feat-agentflow-dynamic-workflows-plan.md` — v0.1 runner (PR #1)
- [x] `docs/plans/2026-10-09-001-feat-agentflow-v02-fusion-plan.md` — v0.2 fusion (PR #4)
- [x] `docs/plans/2026-10-09-002-feat-retries-opt-plan.md` — retries (PR #5)
- [x] `docs/plans/2026-10-09-003-feat-detach-status-plan.md` — detach / status / tail (PR #6)
- [x] `docs/plans/2026-10-10-001-feat-deterministic-suite-ci-plan.md` — M5 deterministic suite + CI (PR #7)
- [x] `docs/plans/2026-10-10-002-feat-ops-parity-plan.md` — M6 ops parity (PR #8)
- [x] `docs/plans/2026-10-10-003-feat-distribution-plan.md` — M7 distribution (PR #9)
- [x] `docs/plans/2026-10-10-004-feat-openrouter-batch-plan.md` — M8 OpenRouter batch adapter (PR #11)
- [x] `docs/plans/2026-10-11-001-feat-watch-live-run-view-plan.md` — `agentflow watch` live run view (PR #14)
