# Changelog

All notable changes to this project are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2026-12-28

### Added

- `agentflow init` for idempotent project initialization.
- Phase-grouped `agentflow watch` view with result one-liners and declared-phase previews.
- `agentflow --detach --tmux` live watch split-pane.
- First-party Hermes adapter.
- Per-call `harness` option for selecting an adapter per agent call.
- Validated structured output with schema repair retries.
- Runtime determinism enforcement for `Date`, `Math.random`, and crypto randomness, with an opt-out flag.
- Script contract parity with Claude workflows: return values, `--args-json`, and exit sandbox.
- Fingerprint-guarded journal replay so stale results cannot surface after input changes.
- Workflow library `audit` and `migrate` scripts plus run-level `cwd`.
- `agent-task-queue` integration for serializing expensive operations across workers.
- Optional debug spine with `AGENTFLOW_DEBUG=1`.

### Changed

- Journal resume, output decoding, CLI flag handling, and run teardown hardening.
- Stray process-group reaping on resume now checks process identity and works on macOS.
- Stop and detach run verification now supports macOS.
- Copyright holder updated to Herzog LLC.
- Release versions are synced from `package.json` to plugin manifests and lockfile roots with `npm run sync:manifests`; `npm test` fails on drift.

### Fixed

- Resumed runs no longer replay stale results when prompt, model, schema, worktree, cwd, permission, routing, or reasoning options change.
- Stray journaled process groups are killed on macOS and Linux when their recorded binary identity matches.
- Process groups with an unverifiable identity are left alone instead of signaled.
