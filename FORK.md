# Fork: sharvinzlife/edgeever

> **Unofficial fork.** This repository is a fork of [`tianma-if/edgeever`](https://github.com/tianma-if/edgeever). It is not affiliated with, authorized, sponsored, or endorsed by the EdgeEver maintainers. The EdgeEver name and logo remain theirs — see the "Trademark and Brand Use" section of [`README.md`](README.md).

Base: upstream **v2.39.0**.

## What this fork changes

- **AI is turned off.** Upstream v2 hands the decrypted AI provider key to clients (`/prepare`
  routes, `/direct-credential` routes, `/provider-relay`). This fork refuses to decrypt it at all:
  `decryptAiCredential` throws `ai_disabled`, and a middleware answers `404 ai_disabled` for the
  paths that would hand out a key. No route, today's or a future one, can return a provider key.
- **Share-link previews, share links that survive the trash, and the calendar** are ported from the
  old v1 fork in separate parts. See [`CHANGELOG.md`](CHANGELOG.md) for what has landed.
- **The upstream updater is removed.** `.github/workflows/sync-edgeever-upstream.yml` can only fail
  on a customized fork, and its failure report does not reach the maintainer (research #112). Upstream
  syncs are done by hand, on request.

## Fork releases are tag-only

Fork releases are tags `<upstream-version>-fork.<n>`. `package.json` and `release-summary.json` are
left at the upstream version so upstream syncs never conflict on them — which means the in-app
version screen still reports the upstream version. The tag and [`CHANGELOG.md`](CHANGELOG.md) are the
record of what the fork adds.

## Local rules that differ from `AGENTS.md`

- AI off is a fork-only policy; the fork code lives in `apps/api/src/fork-no-ai.ts` with one-line
  hooks in `apps/api/src/ai-service.ts` and `apps/api/src/index.ts`, so upstream syncs conflict in a
  few lines only.
- Upstream syncs are manual (see above), overriding the `AGENTS.md` default of keeping the automatic
  upstream sync workflow.
