# Contributing to Vespin

Thanks for your interest in contributing to Vespin, a shared workspace for
your team and its coding agents. Bug reports, fixes, docs, and features are
all welcome.

## Before you start

- **Bugs and small fixes:** open a pull request directly.
- **Features and larger changes:** open an
  [issue](https://github.com/ReviewStage/vespin/issues) first so we can agree
  on the approach before you write code.

[AGENTS.md](AGENTS.md) lists the conventions review checks a pull request
against.

## Set up

To run the checks, you need Linux or macOS, Node.js 24 or newer, and the pnpm
version pinned by `packageManager` in the root `package.json`
(`corepack enable` installs it). To run the desktop app, you need an Apple
silicon Mac on macOS 14 or newer with the Xcode Command Line Tools.

```sh
./scripts/bootstrap.sh             # install dependencies
./scripts/run.sh --fixture smoke   # run the desktop app on fixture data, no account needed
./scripts/run.sh                   # run it signed in to vespin.dev
```

[AGENTS.md](AGENTS.md#layout) describes how the repository is laid out.

## Check your work

```sh
pnpm exec vitest run <path>   # the tests you touched
pnpm check:affected           # checks for what changed since origin/main
pnpm lint:fix                 # formatting and safe lint fixes
./scripts/check.sh            # every check
```

Running checks locally is optional: CI runs every one on Linux.

## Open a pull request

- Use a [Conventional Commits](https://www.conventionalcommits.org/) title,
  such as `fix(panel): keep the draft when switching tasks`.
- Describe what changed and why, and which tests you ran.
- Open it ready for review, not as a draft.

A maintainer reviews it. Once it is approved and CI is green, the merge queue
lands it; see [Commits and merging](AGENTS.md#commits-and-merging).

## License

Vespin is licensed under [Apache-2.0](LICENSE). By contributing, you agree
that your contributions are licensed under the same terms. There is no CLA to
sign.

## Reporting problems

Bugs and feature requests go in
[GitHub issues](https://github.com/ReviewStage/vespin/issues). Report security
vulnerabilities as [SECURITY.md](SECURITY.md) describes, not in a public
issue. Everyone taking part follows the
[Code of Conduct](CODE_OF_CONDUCT.md).
