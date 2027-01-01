# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - Pending

### Added

- `agentflow init` for idempotent project initialization.
- Phase-grouped `agentflow watch` view with result one-liners and declared-phase previews.
- `agentflow run <script> --detach --tmux` live watch split-pane.
- First-party Hermes adapter.
- Per-call `harness` option for selecting an adapter per agent call.
- Validated structured output with schema repair retries.
- Runtime determinism enforcement for `Date`, `Math.random`, and crypto randomness, with an opt-out flag.
- Script contract parity with Claude workflows: return values, `--args-json`, and exit sandbox.
- Fingerprint-guarded journal replay for newly recorded results; legacy records without fingerprints replay unconditionally.
- Workflow library `audit` and `migrate` scripts plus run-level `cwd`.
- `agent-task-queue` integration for serializing expensive operations across workers.
- Optional debug spine with `AGENTFLOW_DEBUG=1`.

### Changed

- Journal resume, output decoding, CLI flag handling, and run teardown hardening.
- Stop and detach run verification now supports macOS.
- Copyright holder updated to Herzog LLC.
- Release versions are synced from `package.json` to plugin manifests and lockfile roots with `npm run sync:manifests`; `npm test` fails on drift.

### Fixed

- Resumed runs no longer replay stale fingerprinted results when prompt, model, schema, worktree, cwd, permission, routing, or reasoning options change; legacy journal records without fingerprints replay as before.
- OpenRouter requests are attributed to agentflow.
- `--cache` no longer returns a result recorded under a different reasoning effort, worktree option or per-call harness. The first run after upgrading does not reuse cache entries written by earlier versions; those calls run again. `--resume` from an older journal is unaffected.
- Stray journaled process groups are killed on macOS and Linux only when the live process reports exactly the start time journaled at spawn.
- Other live process groups, including those journaled by earlier versions, are left alone with a warning that the call will run again beside them.
