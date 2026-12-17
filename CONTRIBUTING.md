# Contributing to Vespin

Thanks for helping make Vespin better. Vespin is a shared workspace for your
team and its coding agents, and contributions of every size are welcome: bug
reports, fixes, docs, and features.

## Before you start

- **Bugs and small fixes:** open a pull request, or an
  [issue](https://github.com/ReviewStage/vespin/issues) first if you'd like
  to talk it through.
- **Features and larger changes:** open an issue first so we can agree on the
  approach before you write code.
- **Anything that widens what Vespin may read or write, or what leaves a
  user's machine,** is a product decision: open an issue rather than a pull
  request.

[AGENTS.md](AGENTS.md) holds the rules review checks a pull request against.
Read its [Never](AGENTS.md#never) section before you start: no credential or
account secret ever reaches a log, an analytics event, a trace, or a fixture.

## Set up

To run the checks, you need Linux or macOS, Node.js 24 or newer, and the pnpm
version pinned by `packageManager` in the root `package.json`
(`corepack enable` installs it). To run the desktop app, you need an Apple
silicon Mac on macOS 14 or newer with the Xcode Command Line Tools.

```sh
./scripts/bootstrap.sh             # install pinned workspace dependencies
./scripts/run.sh --fixture smoke   # run the desktop app on fixture data, no account needed
./scripts/run.sh                   # run it signed in to vespin.dev
```

On Linux, everything but the desktop app works: bootstrap, lint, the vitest
suites, and `./scripts/check.sh`. [docs/RUNNING.md](docs/RUNNING.md) covers
running several instances side by side and against a Vercel Preview.

## Where things live

Application logic lives in `packages/`; an app in `apps/` holds only what is
specific to its platform or deployment. [AGENTS.md](AGENTS.md#layout)
describes the layout, and each package's `package.json` `description` says
what it holds.

## Make your change

Keep the change as small as the job allows. Keep Electron main and preload
code thin, keep the renderer sandboxed, and put platform-independent behavior
in a package. Test with deterministic fixtures, never personal data or live
provider state, as [AGENTS.md](AGENTS.md#testing) describes.

If the work needs access, credentials, hardware, or a product decision you
don't have, say so in the issue or pull request.

## Check your work

```sh
pnpm exec vitest run <path>   # the tests you touched
pnpm check:affected           # portable checks for what changed since origin/main
pnpm lint:fix                 # formatting and safe lint fixes
./scripts/check.sh            # every portable check
```

Running checks locally is optional: CI runs every one on Linux. Nothing in CI
tests the desktop app on a Mac, so say in your pull request if you ran it.

## Open a pull request

- Use a [Conventional Commits](https://www.conventionalcommits.org/) title,
  such as `fix(panel): keep the draft when switching tasks`.
- Open it ready for review, not as a draft.
- Say what changed and why, and which tests you ran and which you left to CI.

A maintainer reviews it. Once it is approved and green, the merge queue tests
it against the latest `main` and lands it; [AGENTS.md](AGENTS.md#commits-and-merging)
has the details.

## License

Vespin is licensed under [Apache-2.0](LICENSE). As section 5 of the license
provides, what you contribute is licensed under the same terms. There is no
CLA to sign.

## Reporting problems

Bugs and feature requests go in
[GitHub issues](https://github.com/ReviewStage/vespin/issues). Security
vulnerabilities do not: see [SECURITY.md](SECURITY.md). Everyone taking part
follows the [Code of Conduct](CODE_OF_CONDUCT.md).
