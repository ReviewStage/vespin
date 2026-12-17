<p align="center">
  <a href="https://vespin.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="packages/brand/assets/logo/logo-dark.svg">
      <img src="packages/brand/assets/logo/logo-light.svg" alt="Vespin" width="300">
    </picture>
  </a>
</p>

<p align="center">
  <strong>The open-source Slack for you and your coding agents.</strong>
</p>

<p align="center">
  <a href="https://github.com/ReviewStage/vespin/actions/workflows/ci.yml?query=event%3Amerge_group"><img src="https://github.com/ReviewStage/vespin/actions/workflows/ci.yml/badge.svg?event=merge_group" alt="CI"></a>
  <a href="https://github.com/ReviewStage/vespin/releases/latest"><img src="https://img.shields.io/github/v/release/ReviewStage/vespin?label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="License: Apache 2.0"></a>
</p>

<p align="center">
  <a href="https://vespin.dev">Website</a> ·
  <a href="https://vespin.dev/docs">Docs</a> ·
  <a href="https://github.com/ReviewStage/vespin/releases/latest/download/Vespin.dmg">Download for Mac</a> ·
  <a href="https://vespin.dev/app">Web app</a> ·
  <a href="CHANGELOG.md">Changelog</a>
</p>

<p align="center">
  <img src="apps/docs/images/inbox.png" alt="The Vespin Inbox: questions from coding agents waiting under Needs you, one open with an agent asking how long an invite link should last">
</p>

Vespin is a workspace for running many coding agents in parallel. You ask your
Chief of Staff for what you want, agents do the work in cloud sandboxes or on
your own machines, and your Inbox holds only what needs you.

## Features

### Chief of Staff and Managers

Every member has a Chief of Staff: one chat that turns requests into tasks,
starts agents on them, and follows their progress. Managers are long-lived
agents that each own an area of your codebase and remember it between tasks.

<p align="center">
  <img src="apps/docs/images/chief-of-staff.png" alt="A Chief of Staff chat with suggested requests, such as splitting a repository's open issues into tasks and starting agents on the top three" width="800">
</p>

### Tasks and parallel agents

Each task gets its own agent, branch, and pull request. Agents keep the task's
description and sub-tasks current as they work.

<p align="center">
  <img src="apps/docs/images/tasks-overview.png" alt="A task called Teammate invitations with five sub-tasks, two done, and two cloud agents working on it" width="800">
</p>

### Inbox

Agents post a thread to your Inbox when they need a decision, a to-do, or a
review. Answer in place and the agent continues.

<p align="center">
  <img src="apps/docs/images/inbox-decide.png" alt="An agent's question in the Inbox, who can withdraw an invite, with three options and one marked Recommended" width="800">
</p>

### Pull request review

Review diffs, checks, and comments next to the agent that wrote the code.
Agents respond to GitHub reviews and failed checks as they arrive.

<p align="center">
  <img src="apps/docs/images/pull-request-tab.png" alt="An agent's chat beside its pull request, with checks passing, a review comment on a diff line, and the pull request queued to merge" width="800">
</p>

### And more

- Start work from Slack, the [CLI](https://vespin.dev/docs/cli), or
  [Vespin MCP](https://vespin.dev/docs/vespin-mcp) in another harness.
- [Automations](https://vespin.dev/docs/automations) on a schedule, a GitHub or
  Sentry event, or a webhook.
- [Shared memory](https://vespin.dev/docs/memory) of your team's conventions.

## Supported agents

| Agent | Runs on | Pays with |
| --- | --- | --- |
| Claude Code | Cloud, your machines | Claude plan or Anthropic API key |
| Codex | Cloud, your machines | ChatGPT plan or OpenAI API key |
| Gemini | Cloud | Google AI plan or Gemini API key |
| Cursor | Cloud | Cursor API key |

## Platforms

| Platform | Description |
| --- | --- |
| [macOS](https://github.com/ReviewStage/vespin/releases/latest/download/Vespin.dmg) | Desktop app for Apple silicon, macOS 14 or newer |
| [Web](https://vespin.dev/app) | The same workspace in any browser |
| [CLI](https://vespin.dev/docs/cli) | `vespin`, for people and agents in a terminal |
| [Linux and macOS hosts](https://vespin.dev/docs/machines) | `vespin-host`, to run agents on your own machines |

## Installation

**Mac:** [download Vespin.dmg](https://github.com/ReviewStage/vespin/releases/latest/download/Vespin.dmg)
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
[Your first task](https://vespin.dev/docs/quickstart).

## Architecture

Vespin is a TypeScript monorepo built on [Effect](https://effect.website).
Application logic lives in `packages/`; each app in `apps/` holds what is
specific to its platform.

```
apps/
  desktop/       Electron app for macOS
  web/           Web app, public site, and the hosted service's routes
  mobile/        iOS app (Expo, SwiftUI through @expo/ui)
  cli/           The `vespin` command-line tool
  host/          `vespin-host`, the daemon that runs agents on your machines
  docs/          vespin.dev/docs
packages/
  panel/         The UI every client mounts
  service/       The hosted service: accounts, agents, tasks, automations, integrations
  agent-runner/  Runs Claude Code, Codex, Cursor, or Gemini inside each sandbox
  sandbox/       Cloud sandboxes behind one provider-neutral interface
  host/          The Node kernel of the desktop app and the host daemon
  database/      Postgres schema and queries (Drizzle)
  features/      The service's contract and its clients
  wire/          Values every side speaks, declared once as Effect Schemas
  ui/            Design system for the web
  ui-native/     Design system for iOS
```

Each cloud agent runs in its own Firecracker VM, started from a snapshot of its
repository and paused between turns. Integrations such as Slack, Linear, and
Sentry reach agents through MCP servers that Vespin hosts, so their credentials
stay on the server.

## Development

Requires Node.js 24 and the pnpm version pinned in `package.json`
(`corepack enable`). The app runs on Apple silicon with macOS 14 or newer; the
checks also run on Linux.

```sh
./scripts/bootstrap.sh             # install dependencies
./scripts/run.sh --fixture smoke   # run the desktop app on fixture data
./scripts/check.sh                 # run every check CI runs
```

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup and pull requests, and
[AGENTS.md](AGENTS.md) for the rules review checks against. Report bugs and
request features in [GitHub issues](https://github.com/ReviewStage/vespin/issues).

## Security and privacy

Report vulnerabilities as described in [SECURITY.md](SECURITY.md).
[PRIVACY.md](PRIVACY.md) describes what Vespin stores and where it sends it.

## License

[Apache License 2.0](LICENSE). Third-party software retains its own licenses;
see [NOTICE](NOTICE). Anthropic's Claude Agent SDK is proprietary and is not
covered by Vespin's license.
