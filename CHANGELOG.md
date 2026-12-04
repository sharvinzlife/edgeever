# Changelog

Fork releases of `sharvinzlife/edgeever`, a fork of [`tianma-if/edgeever`](https://github.com/tianma-if/edgeever).
This fork is not affiliated with, authorized, or endorsed by the EdgeEver maintainers.

## Versioning

Fork versions are `<upstream-version>-fork.<n>`, where `<upstream-version>` is the upstream release
this fork is built on. `v2.39.0-fork.1` therefore means: the first fork release on top of upstream
`v2.39.0`.

**Fork releases are tag-only.** `package.json` and `release-summary.json` are left untouched at the
upstream version so that upstream syncs never conflict on them. The consequence is deliberate: the
in-app version screen still reports the upstream version. The fork tag — not the app — is the record
of what changed.

---

## v2.39.0-fork.1 (unreleased)

Base: upstream [`v2.39.0`](https://github.com/tianma-if/edgeever/releases/tag/v2.39.0).

Rebased on upstream v2.39.0. This server runs without AI.

### Changed

- **AI is disabled at the credential choke point.** `decryptAiCredential` refuses to decrypt and
  throws an `ai_disabled` `AppError` (`apps/api/src/ai-service.ts`). Upstream v2 hands the decrypted
  provider key to clients through `/prepare` routes, `/direct-credential` routes and
  `/provider-relay`; refusing decryption means no route, present or future, can return a key.
- **Those paths answer `404 ai_disabled`** through a fork middleware
  (`apps/api/src/fork-no-ai.ts`), so clients get one clear answer instead of an error from deeper
  down.
- **The upstream updater workflow is removed** (`.github/workflows/sync-edgeever-upstream.yml`).
  It can only fail on a customized fork, and its failure report does not reach the maintainer
  (research #112). Upstream syncs are done by hand on request.

### Notes

- Availability probes report providers as "credentials unavailable", which is the true state with
  AI off: a provider shows as not enabled rather than serving a key.

### Testing

- `bun test apps/api/src/fork-no-ai.test.mjs` — 6 pass, 0 fail (path matcher, middleware, and the
  choke point).
- Upstream AI tests that expected a key to be served now expect `ai_disabled`, each marked
  `// fork: no AI (research #112)`.
