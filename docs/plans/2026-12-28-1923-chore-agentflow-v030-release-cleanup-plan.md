---
title: Agentflow v0.3.0 Release Prep and Cleanup - Plan
type: chore
date: 2026-12-28
artifact_contract: ce-unified-plan/v1
artifact_readiness: implementation-ready
product_contract_source: ce-plan-bootstrap
execution: code
---

# Agentflow v0.3.0 Release Prep and Cleanup

## Goal Capsule

Prepare `duketopceo/agentflow` for a clean v0.3.0 release without pushing the tag or publishing the package. Add one source of truth for release versions, bump the package and plugin manifests to 0.3.0, publish accurate release notes and status docs, and fix the macOS `reapStrays` failure found in the baseline test run. Preserve dated historical docs and leave unrelated open work untouched.

## Product Contract

### Summary

Agentflow has shipped 38 commits since the last tag, v0.2.0, including several user-visible features. Its version is duplicated across ten manifest files, the README still describes v0.2, and no changelog records the release. On macOS, one runtime test fails because `reapStrays` only inspects Linux `/proc`. This work makes release preparation repeatable and truthful.

### Problem Frame

Release state is maintained by hand. `package.json`, `package-lock.json`, eight plugin or extension manifests, and the Claude marketplace metadata all carry version 0.2.0. Drift is easy to miss because CI has no version-consistency check.

The release workflow verifies that the tag matches `package.json`, but nothing verifies the plugin manifests. A user installing through a plugin surface can receive stale metadata.

The baseline test suite also fails on macOS: 263 of 264 tests pass. `reapStrays` reads `/proc/${pgid}/cmdline` and silently skips entries when `/proc` is unavailable. CI runs only on Ubuntu, so this gap stayed hidden.

Documentation still says v0.2 in the README, marks U10 as planned in the roadmap, and contains a stale TODO about replacing a design image. Publishing docs correctly report 0.2.0 as the live registry version; they must not claim 0.3.0 is published before it is.

### Requirements

#### Manifest and version consistency

- R1. A repository script syncs the release version from `package.json` to every derivative release manifest and both root version fields in `package-lock.json`.
- R2. The same script supports a check mode that exits non-zero when any target version differs from `package.json`.
- R3. `npm test` runs the manifest check before the test suite, so local and CI test runs fail on drift.
- R4. Tests cover clean state, drift detection, sync behavior, preservation of unrelated manifest fields and formatting, and a missing target file.

#### v0.3.0 release metadata

- R5. `package.json`, `package-lock.json`, all plugin and extension manifests, and Claude marketplace metadata report version 0.3.0.
- R6. A root `CHANGELOG.md` records v0.3.0 with release notes grouped from commits since v0.2.0.
- R7. Release notes list only changes present in `git log v0.2.0..HEAD`; they distinguish shipped product changes from internal plans, evals, and docs.

#### Status documentation

- R8. README status reflects v0.3 and no longer contains the stale image TODO; illustrative imagery is labeled as illustrative.
- R9. ROADMAP marks U10 done and records the v0.3.0 release scope without changing historical milestone entries.
- R10. Publishing and submission docs keep 0.2.0 as the live registry version and describe the pending 0.3.0 tag and approval steps accurately.

#### macOS runtime reliability

- R11. `reapStrays` identifies journaled process groups on macOS as well as Linux before signaling them.
- R12. When process identity cannot be determined, `reapStrays` skips the entry instead of killing an unverified group.
- R13. The runtime test suite passes on macOS and Linux, and CI includes a macOS test leg.

### Scope Boundaries

In scope: the runtime fix for `reapStrays`, manifest sync automation, version bump to 0.3.0, changelog, status docs, and CI coverage on macOS.

Out of scope: pushing the v0.3.0 tag, publishing to npm, creating a GitHub Release, changing the release workflow's permissions or publishing behavior, closing or rebasing PR #57, deleting remote branches, dependency upgrades or `npm audit` remediation, and deleting historical plan or research documents.

## Planning Contract

### Key Technical Decisions

- KTD1. `package.json` is the only version source. The sync script updates version-bearing paths only; names, descriptions, author fields, tags, and harness-specific schema fields stay untouched.
- KTD2. Target version is 0.3.0. Commits since v0.2.0 add features and a new adapter, so semantic versioning calls for a minor bump.
- KTD3. The sync script includes `package-lock.json` root and workspace-root version fields alongside the published manifests. This keeps one command responsible for all release-version copies.
- KTD4. `npm test` invokes the check before `node --test`. The release workflow already runs `npm test`, so no separate release-workflow check is required.
- KTD5. `reapStrays` keeps Linux `/proc` inspection and adds a POSIX fallback for macOS. The fallback compares the recorded program identity with the live group's command before signaling.
- KTD6. CI adds macOS to the existing test matrix. The aggregate `test-suite` check continues to gate on the full matrix.
- KTD7. Dated research notes, smoke matrices, and historical plans remain historical snapshots. Current-state claims are corrected; dated observations are not rewritten.

### Assumptions

- The user authorizes release preparation in a pull request, not a tag push or publication.
- npm and GitHub publication remain gated by the existing tag workflow and npm environment approval.
- Plugin manifest descriptions intentionally vary by harness and must not be normalized.
- Adding `macos-latest` to CI is acceptable for this public repository and stays within free hosted-runner limits.

### Risks and Mitigations

- Risk: a macOS fallback could signal the wrong process group after PID reuse. Mitigation: verify the recorded program identity before signaling; skip when identity is unavailable.
- Risk: rewriting manifests could reorder fields or change formatting. Mitigation: preserve surrounding file content and assert unrelated fields remain unchanged in tests.
- Risk: docs imply 0.3.0 is already published. Mitigation: label it pending until the tag is pushed and npm confirms the version.
- Risk: release notes overstate internal planning commits. Mitigation: derive notes from shipped feature and fix commits, and exclude plans and evals unless they changed product behavior.

### Sequencing

U1 establishes the sync mechanism before U2 changes the version. U3 and U4 update release and status docs after the version exists. U5 fixes the baseline macOS failure independently and widens CI coverage.

## Implementation Units

### U1. Add manifest version sync and drift check

- **Goal:** Make `package.json` the single source for derivative release versions.
- **Changes:** Add `scripts/sync-manifests.mjs` with default sync mode and `--check` mode. Targets are `plugin.json`, `plugins/agentflow/package.json`, `gemini-extension.json`, `.claude-plugin/plugin.json`, `.claude-plugin/marketplace.json`, `.codex-plugin/plugin.json`, `.cursor-plugin/plugin.json`, `.devin-plugin/plugin.json`, `.factory-plugin/plugin.json`, and the two root version fields in `package-lock.json`. Add package scripts for sync and check, and prepend check to `npm test`.
- **Verification:** The check passes at the starting version. A temporary drifted manifest makes check fail and sync repairs it. Unrelated fields and formatting remain stable. A missing target produces a clear non-zero failure.
- **Tests:** Add `tests/manifests.test.mjs` covering R1 through R4.

### U2. Bump release version to 0.3.0

- **Goal:** Set the repository to the next minor release consistently.
- **Changes:** Update `package.json` to 0.3.0, run the sync script, and confirm every target reports 0.3.0. Update the package-lock root fields through the same script.
- **Verification:** `node scripts/sync-manifests.mjs --check` passes. `npm pack --dry-run` shows `@lukedaduke/agentflow@0.3.0` and does not include local or secret files.
- **Dependencies:** U1.
- **Tests:** Existing manifest tests assert all target paths resolve to the package version.

### U3. Add the v0.3.0 changelog

- **Goal:** Give users and maintainers an accurate record of changes since v0.2.0.
- **Changes:** Add `CHANGELOG.md` with a v0.3.0 section grouped into Added, Changed, and Fixed. Cover project initialization, phase-grouped watch view, detach/tmux watch split-pane, Hermes adapter, per-call harness selection, structured output validation and repair retries, runtime determinism enforcement, script contract parity, fingerprint-guarded resume replay, workflow audit/migrate and run cwd, task-queue adoption, pgid reaping, the hardened resume/output/CLI/teardown fixes, and the copyright-holder change to Herzog LLC. Omit internal plan and eval commits that do not change user behavior.
- **Verification:** Every listed feature or fix traces to a commit in `git log v0.2.0..HEAD`. The file does not claim 0.3.0 is published.
- **Tests:** Documentation-only unit; validated by diff review against commit history.

### U4. Refresh release and status documentation

- **Goal:** Remove stale status and TODO copy without rewriting history or claiming publication.
- **Changes:** Update README status from v0.2 to v0.3. Replace the design-proposal image TODO with a plain caption stating the image is illustrative, not a live capture. Mark ROADMAP U10 done and record v0.3.0 scope in the current release area. Update publishing docs with a pending 0.3.0 checklist: merge, tag `v0.3.0`, confirm tag matches package version, approve npm environment, verify npm and provenance, then update published-version tables. Keep existing 0.2.0 live rows intact until publication.
- **Verification:** No doc says 0.3.0 is live. README has no stale TODO. ROADMAP U10 points to the sync script and test.
- **Dependencies:** U2, U3.
- **Tests:** Documentation-only unit; verified by targeted search for `v0.2` status claims, TODO markers, and premature 0.3.0 publication claims.

### U5. Fix macOS stray-process reaping and cover macOS in CI

- **Goal:** Make `reapStrays` work on macOS and prevent future platform-only test regressions.
- **Changes:** In `src/runtime.mjs`, preserve Linux `/proc` identity lookup and add a macOS-compatible fallback using standard process inspection that returns the process-group command/identity. Only signal the group when the recorded journal program matches the live identity. If inspection fails or identity is ambiguous, skip. Add focused tests for the fallback decision, including unverifiable identity, without mocking the process table. Extend `.github/workflows/test.yml` to run tests on `macos-latest` alongside `ubuntu-latest` for supported Node versions, keeping `test-suite` as the aggregate required check.
- **Verification:** The previously failing test at `tests/runtime.test.mjs:776` passes on macOS. Full `npm test` passes locally on macOS. CI passes both OS legs.
- **Tests:** Existing `reapStrays` integration test plus new identity-decision tests for R11 through R13.

## Verification Contract

- `node scripts/sync-manifests.mjs --check` exits 0 with all manifests at 0.3.0.
- `npm test` passes on macOS locally and on Ubuntu and macOS in CI, including the manifest check and the `reapStrays` test.
- `npm pack --dry-run` reports version 0.3.0 with no secrets, journals, or local cache files.
- `rg --hidden -n '"version": "0\.2\.0"' package.json plugin.json plugins/agentflow/package.json gemini-extension.json .claude-plugin .codex-plugin .cursor-plugin .devin-plugin .factory-plugin package-lock.json` finds no release manifest still at 0.2.0; historical docs may retain dated 0.2.0 references.
- Release metadata inspection confirms no tag push, npm publication, or GitHub Release occurred during this work.

## Definition of Done

- All requirements R1 through R13 are satisfied or explicitly reported as residual with evidence.
- Manifest sync tests, runtime tests, and the full suite pass locally on macOS.
- CI is green on Ubuntu and macOS.
- The PR contains the prep changes only; no tag, npm publish, GitHub Release, branch deletion, or external PR action occurs.
- PR body lists validation commands, results, and deferred items: v0.3.0 tag/publication, PR #57 conflict, old remote branches, and dependency audit findings.
