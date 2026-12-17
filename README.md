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

## What's Vespin?

Vespin is one place to run a team of coding agents. You ask for a change in
chat. Agents work on it in parallel, each on its own branch, in a cloud
sandbox or on your own machine. They only ping you when they need a decision
or a review, and they open pull requests you review and merge in the app.

It runs on the agent plans you already pay for. Vespin doesn't bill for model
usage.

## How it works

### 1. Ask your Chief of Staff

Every member gets a Chief of Staff: one chat for all of your work. It turns a
request into tasks, starts an agent on each, or hands the work to a
**Manager**, a long-lived agent that owns one area of your codebase and
remembers it.

<p align="center">
  <img src="apps/docs/images/chief-of-staff.png" alt="A Chief of Staff chat with suggested requests, such as splitting a repository's open issues into tasks and starting agents on the top three" width="800">
</p>

### 2. Agents work in parallel

Each task gets its own agent, branch, and pull request. Agents keep the task's
description and sub-tasks current as they go, so you can see where things
stand without reading transcripts.

<p align="center">
  <img src="apps/docs/images/tasks-overview.png" alt="A task called Teammate invitations with five sub-tasks, two done, and two cloud agents working on it" width="800">
</p>

### 3. Answer in the Inbox

An agent posts to your Inbox only when it needs you: a decision, a to-do, or
a review. Pick an option, add a note, and it keeps going.

<p align="center">
  <img src="apps/docs/images/inbox-decide.png" alt="An agent's question in the Inbox, who can withdraw an invite, with three options and one marked Recommended" width="800">
</p>

### 4. Review and merge

Diffs, checks, and review comments live next to the agent that wrote the code.
Agents hear about GitHub reviews and failed checks as they happen, and push
fixes on their own.

<p align="center">
  <img src="apps/docs/images/pull-request-tab.png" alt="An agent's chat beside its pull request, with checks passing, a review comment on a diff line, and the pull request queued to merge" width="800">
</p>

You can also start work from Slack, the [`vespin` CLI](https://vespin.dev/docs/cli),
[Vespin MCP](https://vespin.dev/docs/vespin-mcp) in another harness, or an
[automation](https://vespin.dev/docs/automations) on a schedule, a GitHub or
Sentry event, or a webhook.

## Supported agents

| Agent | Runs on | Pays with |
| --- | --- | --- |
| Claude Code | Cloud, your machines | Claude plan or Anthropic API key |
| Codex | Cloud, your machines | ChatGPT plan or OpenAI API key |
| Gemini | Cloud | Google AI plan or Gemini API key |
| Cursor | Cloud | Cursor API key |

## Platforms

| Where | What you get |
| --- | --- |
| [macOS](https://github.com/ReviewStage/vespin/releases/latest/download/Vespin.dmg) | The desktop app, for Apple silicon on macOS 14 or newer |
| [Web](https://vespin.dev/app) | The same workspace in a browser, phone included |
| [CLI](https://vespin.dev/docs/cli) | `vespin` for people in a terminal and for agents calling from a shell |
| [Your machines](https://vespin.dev/docs/machines) | `vespin-host` runs agents on a Linux server or an Apple silicon Mac |
| iPhone | Native app, coming soon |

## Quickstart

1. **Get the app.** [Download for Mac](https://github.com/ReviewStage/vespin/releases/latest/download/Vespin.dmg)
   or open the [web app](https://vespin.dev/app).
2. **Connect an agent and GitHub.** Sign in with Google or GitHub, paste a plan
   token or API key, and install the GitHub App on the repositories agents may
   work in.
3. **Ask for a change.** Tell your Chief of Staff the repository and what to
   change, answer its questions, and review the pull request.

See [Install](https://vespin.dev/docs/install) and
[Your first task](https://vespin.dev/docs/quickstart) for the details.

### Run agents on your own machine

On an Apple silicon Mac or a Linux server, run this as the user who should run
agents, without `sudo`:

```sh
curl -fsSL https://vespin.dev/install.sh | sh
```

Open the link it prints, check that the code matches, and approve the
connection. Each agent gets a VM of its own where the machine can run one
(Apple silicon, or Linux with KVM). To use the Mac you run the app on, open
**Settings › Your machines** and turn on **Run agents here when picked**. See
[Machines](https://vespin.dev/docs/machines) for the isolation model.

### Use the CLI

With Node.js 20 or newer:

```sh
npm i -g vespin
vespin login
vespin --help
```

## Architecture

Vespin is a TypeScript monorepo built on [Effect](https://effect.website).
Application logic lives in `packages/`; each app in `apps/` holds only what is
specific to its platform.

```
apps/
  desktop/   Electron app for macOS
  web/       Web app, public site, and the hosted service's Vercel routes
  mobile/    iOS app (Expo, SwiftUI through @expo/ui)
  cli/       The `vespin` command-line tool
  host/      `vespin-host`, the daemon that runs agents on your machines
  docs/      vespin.dev/docs
packages/
  panel/         The UI every client mounts
  service/       The hosted service: accounts, agents, tasks, automations, integrations
  agent-runner/  The runner inside each sandbox that drives Claude Code, Codex, Cursor, or Gemini
  sandbox/       Cloud sandboxes behind one provider-neutral interface
  host/          The Node kernel of the desktop app and the host daemon
  database/      Postgres schema and queries (Drizzle)
  features/      The service's contract and its clients
  wire/          Values every side speaks, declared once as Effect Schemas
  ui/, ui-native/  Design systems for the web and iOS
```

**Integration tokens stay out of the sandbox.** Each cloud agent runs in a
sandbox of its own. Its integrations, such as Slack, Linear, or Sentry, reach
it as MCP servers hosted by Vespin, called with the agent's own credential, so
the tokens behind them never enter the sandbox. `git` and `gh` fetch a GitHub
token for the repository only when they need one.
Variables you add under **Cloud environment** are the exception: they're set
in every sandbox so your tests and dev server can use them.

## Local development

You need Node.js 24 or newer and the pnpm version pinned in `package.json`
(`corepack enable` installs it). The app runs on an Apple silicon Mac with
macOS 14 or newer; the checks also run on Linux.

```sh
./scripts/bootstrap.sh             # install pinned dependencies
./scripts/run.sh --fixture smoke   # run the desktop app on fixture data, no account needed
./scripts/check.sh                 # every portable check CI runs
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the rest of the setup and how to open
a pull request. [AGENTS.md](AGENTS.md) holds the rules review checks against,
for people and coding agents alike.

## Self-hosting and privacy

Self-hosting the backend isn't supported yet. The apps and CLI use the hosted
service at vespin.dev. You can keep agents on your own hardware by running them
on [your machines](https://vespin.dev/docs/machines).

[PRIVACY.md](PRIVACY.md) says what Vespin stores and where it sends it. Report
vulnerabilities through [SECURITY.md](SECURITY.md), and bugs and feature
requests in [GitHub issues](https://github.com/ReviewStage/vespin/issues).

## License

[Apache License 2.0](LICENSE). Third-party software retains its own licenses;
see [NOTICE](NOTICE). Anthropic's Claude Agent SDK is proprietary and is not
covered by Vespin's license.
