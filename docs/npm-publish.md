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
After merge: confirm `npm test` is green, push tag `v0.3.0`, approve the
`release.yml` `npm` environment, and verify the registry shows 0.3.0 with
provenance before updating the published-version tables.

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
4. Push the matching `vX.Y.Z` tag and approve the `release.yml` `npm`
   environment. Do not publish with a long-lived token.

## Post-publish

- Add the npm row to the README install table and `docs/publish-matrix.md`.
- `docs/submissions.md` cursor.directory install note gains the npx path.
