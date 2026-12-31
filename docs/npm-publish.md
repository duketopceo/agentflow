# npm publish — done

**Trusted publisher live (2026-10-21):** OIDC connection armed —
GitHub Actions `duketopceo/agentflow`, workflow `release.yml`, environment
`npm`, publish + dist-tag allowed. Future releases: `git tag vX.Y.Z &&
git push --tags` → tests → `npm` env approval → provenance publish, zero
tokens. Note: the TP setup gate is security-key/passkey-only (no password
fallback) — the ceremony only completes in a browser profile where the
user's passkey lives (work-profile BrowserOS worked; neo's clean profile
and headless contexts cannot reach it — no FIDO device on this machine).

**Published (2026-10-17):** [`@lukedaduke/agentflow@0.2.0`](https://www.npmjs.com/package/@lukedaduke/agentflow)
— install-verified (`npm i @lukedaduke/agentflow` + `agentflow --version`
in a scratch dir). Published via a granular access token
(`agentflow-publish`, bypass-2FA, read+write, all packages, 30-day expiry)
minted through the BrowserOS neo web session after the account suspension
lifted.

**Next release — 0.3.0 (pending):** Version 0.3.0 is staged in the repository
with `CHANGELOG.md` and synced manifests. It is not tagged or published yet.
After merge: confirm `npm test` is green, confirm **no `NPM_PUBLISH_KEY`
secret** is set at environment, repository, or organization scope, push tag `v0.3.0`
from the merged default-branch HEAD, approve the `release.yml` `npm`
environment, and verify the registry shows 0.3.0 with provenance before
updating the published-version tables. `release.yml` picks its auth path from
`NPM_PUBLISH_KEY`: when that secret is nonempty it publishes with the token
and skips `--provenance`; only the empty-secret OIDC path produces provenance.
If a token secret is set, remove it from every scope before tagging —
do not tag until the provenance-capable path is confirmed.

**Decision (2026-10-13):** published name is **`@lukedaduke/agentflow`** —
the bare `agentflow` is rejected by npm's similarity guard (`403: too
similar to existing package agent-flow`). The `agentflow` CLI binary name
is unchanged; `npm i -g @lukedaduke/agentflow` installs `agentflow` on PATH.
`@duketopceo/agentflow` is NOT an option — npm username is `lukedaduke`,
there is no `duketopceo` npm user or org.

**Auth notes:** login via password + a recovery code — the stored `Npmjs`
keyring entry is the password, not a token. npm account 2FA is **WebAuthn
security key**, not TOTP — recovery codes pass web login but are rejected
by CLI `--otp`. npm's suspension is a **rolling cooldown that re-arms on
any security-sensitive action** (each recovery-code login reset it); token
minting works only inside a lifted window. Token creation also demands a
fresh step-up — "Confirm password" path works without the security key.
npm ref-clicks intermittently no-op on auth/settings pages — DOM `.click()`
via evaluate is the reliable fallback.

Runbook: `~/.agents/skills/web-auth-recovery/SKILL.md` captures the full
recovery procedure including the pacing rule.

## Why publish

- `command: "agentflow"` in `.mcp.json` and every manifest's `mcpServers`
  block resolves cleanly once `agentflow` is a global install —
  `npx -y @lukedaduke/agentflow mcp` also becomes a zero-install fallback.
- Plugin installs that clone without `npm install` keep working: the MCP
  server and runner are zero-dependency.

## Pre-publish checklist

1. Set the version in `package.json`, then run `npm run sync:manifests`.
   `package.json` is the only version source; the script updates plugin
   manifests and the lockfile root fields.
2. Run `npm test`. The test script runs `sync-manifests.mjs --check` before
   the suite, so drift fails locally and in CI.
3. Run `npm pack --dry-run` and inspect the tarball list.
4. Commit the synced manifests with the version bump and merge that change to
   the default branch. A tag pushed before the merge points at the old commit
   and fails `release.yml`'s tag-matches-`package.json` guard.
5. After the merge, check out the default branch, pull, and confirm `HEAD`
   matches `origin` (`git fetch origin && git rev-parse HEAD origin/main`).
6. Check every scope the job can read secrets from: confirm **no
   `NPM_PUBLISH_KEY` secret** exists on the `npm` environment, the repository,
   or (for an organization-owned repo) the organization. If any of them sets
   it, `release.yml` takes the token path, cannot produce provenance, and skips
   OIDC — remove the secret before tagging.
7. From the verified merged HEAD, push the matching `vX.Y.Z` tag and approve
   the `release.yml` `npm` environment. The empty-secret OIDC path is the
   only provenance-capable publish; do not publish with a long-lived token.

## Post-publish

- Once the registry shows the version with provenance, replace "pending" for it
  in this guide and `ROADMAP.md`, and date its `CHANGELOG.md` heading.
- Add the npm row to the README install table and `docs/publish-matrix.md`.
- `docs/submissions.md`: update the version and date in the npm registry row,
  and add the npx path to the cursor.directory install note.
