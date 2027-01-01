<p align="center">
  <a href="https://vespin.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="packages/brand/assets/logo/logo-dark.svg">
      <img src="packages/brand/assets/logo/logo-light.svg" alt="Vespin" width="300">
    </picture>
  </a>
</p>

<p align="center">
  <strong>The open-source Slack for engineers and coding agents.</strong>
</p>

<p align="center">
  <a href="https://github.com/stageinc/vespin/actions/workflows/ci.yml?query=event%3Amerge_group"><img src="https://github.com/stageinc/vespin/actions/workflows/ci.yml/badge.svg?event=merge_group" alt="CI"></a>
  <a href="https://github.com/stageinc/vespin/releases/latest"><img src="https://img.shields.io/github/v/release/stageinc/vespin?label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="License: Apache 2.0"></a>
</p>

<p align="center">
  <a href="https://vespin.dev">Website</a> ·
  <a href="https://vespin.dev/docs">Docs</a> ·
  <a href="https://github.com/stageinc/vespin/releases/latest/download/Vespin.dmg">Download for Mac</a> ·
  <a href="https://vespin.dev/app">Web app</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="https://iaomubpshw77mzxr.public.blob.vercel-storage.com/docs/chief-of-staff-dark.a2ea8bd1e60b.png" alt="The Chief of Staff chat in dark mode, in a Mac window on a Golden Gate wallpaper: Dean Stratakos's requests with thread replies under them, and the Chief of Staff's report on Bug Fixer's nightly Sentry sweep">
</p>

Vespin is a Slack-style workspace for coding agents, with long-lived managers
and a built-in decision inbox. Ask your Chief of Staff for what you want. It
delegates to Claude Code, Codex, Antigravity, and Grok Build in cloud sandboxes
or on your own machines, and posts to your Inbox when something needs you.

## Features

### Chief of Staff and managers

Every member has a Chief of Staff: one chat that turns requests into tasks,
starts agents on them, and follows their progress. Managers are long-lived
agents that each own an area of your codebase and remember it between tasks.

<p align="center">
  <img src="https://iaomubpshw77mzxr.public.blob.vercel-storage.com/docs/managers-dark.69c3fa39ef42.png" alt="The Product manager's Overview in dark mode: its usage over the last 30 days, one question waiting on you, its agents with their pull requests, its open tasks, and the tasks done this week, with the managers listed in the sidebar" width="800">
</p>

### Tasks

A task holds one piece of work: its description, sub-tasks, agents, and their
pull requests. Agents keep the description and sub-tasks current as they work.

<p align="center">
  <img src="https://iaomubpshw77mzxr.public.blob.vercel-storage.com/docs/tasks-overview.ce758281db80.png" alt="A task called Teammate invitations with five sub-tasks, two done, and two cloud agents" width="800">
</p>

### Inbox

Agents post a thread to your Inbox when they need a decision, a to-do, or a
review. Answer in place and the agent continues.

<p align="center">
  <img src="https://iaomubpshw77mzxr.public.blob.vercel-storage.com/docs/inbox-dark.4f75bf58916c.png" alt="The Vespin Inbox in dark mode, in its Feed view: questions from coding agents waiting under Needs your call, the first asking whether to ship v0.64.0 tonight" width="800">
</p>

## Supported agents

| Agent | Pays with |
| --- | --- |
| Claude Code | Claude plan or Anthropic API key |
| Codex | ChatGPT plan or OpenAI API key |
| Antigravity (Gemini) | Google AI plan or Gemini API key |
| Grok Build | Grok Build API key |

## Installation

**Mac:** [download Vespin.dmg](https://github.com/stageinc/vespin/releases/latest/download/Vespin.dmg)
and drag it to Applications.

**Web:** open [vespin.dev/app](https://vespin.dev/app).

**CLI:** with Node.js 20 or newer:

```sh
npm i -g vespin
vespin login
```

**Your own machines:** on an Apple silicon Mac or a Linux server, run this as
the user who should run agents:

```sh
curl -fsSL https://vespin.dev/install.sh | sh
```

Then sign in, connect an agent plan or API key and GitHub, and ask your Chief
of Staff for a change. See [Install](https://vespin.dev/docs/install) and
[managers](https://vespin.dev/docs/managers).

## Contributing

Development requires Node.js 24 or newer and the pnpm version pinned in
`package.json` (`corepack enable`). The app runs on Apple silicon with macOS 14
or newer; the checks also run on Linux.

```sh
./scripts/bootstrap.sh             # install dependencies
./scripts/run.sh --fixture smoke   # run the desktop app on fixture data
./scripts/check.sh                 # run lint, type checks, and tests
```

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and pull requests, and
[AGENTS.md](AGENTS.md) for the rules review checks against. Report bugs and
request features in [GitHub issues](https://github.com/stageinc/vespin/issues).

## License

[Apache License 2.0](LICENSE). Third-party software retains its own licenses;
see [NOTICE](NOTICE). Anthropic's Claude Agent SDK is proprietary and is not
covered by Vespin's license.
