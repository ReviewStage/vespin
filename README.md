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

Vespin is an open-source, Slack-style app for working with your coding agents.

When we worked on our last projects, running a few agents at once wore us out.
Agents kept stopping to ask questions, and every chat turned into a wall of
text. Past three or four agents, we spent most of our day switching between
transcripts and splitting up work.

So we built Vespin for ourselves. You talk to one agent, your Chief of Staff,
and it does the coordinating. Your other agents only post to your Inbox when
they need a decision or a review.

It runs on the Claude, Codex, or Gemini plan you already pay for. We don't bill
for model usage.

## How it works

### 1. Talk to your Chief of Staff

Everyone gets a persistent agent called their Chief of Staff. It turns what you
ask for into tasks, hands them to other agents, and keeps an eye on how they're
doing.

For a part of your codebase that needs an owner, it can set up a **Manager**.
A Manager is a long-lived agent that remembers its area, so you don't have to
explain it twice.

<p align="center">
  <img src="apps/docs/images/chief-of-staff.png" alt="A Chief of Staff chat with suggested requests, such as splitting a repository's open issues into tasks and starting agents on the top three" width="800">
</p>

### 2. Agents work in parallel

Each task gets its own agent, branch, and pull request. Agents keep the task's
description and sub-tasks up to date as they go. You can see where things
stand without reading a single transcript.

<p align="center">
  <img src="apps/docs/images/tasks-overview.png" alt="A task called Teammate invitations with five sub-tasks, two done, and two cloud agents working on it" width="800">
</p>

### 3. Answer in the Inbox

Agents don't ping you for every little thing. When one needs you, it
posts a thread to your Inbox with the options it sees. Pick one, add a note if
you want, and it gets back to work.

<p align="center">
  <img src="apps/docs/images/inbox-decide.png" alt="An agent's question in the Inbox, who can withdraw an invite, with three options and one marked Recommended" width="800">
</p>

### 4. Review and merge

Diffs, checks, and review comments sit right next to the agent that wrote the
code. When a reviewer leaves a comment or a check fails, the agent hears about
it and pushes a fix.

<p align="center">
  <img src="apps/docs/images/pull-request-tab.png" alt="An agent's chat beside its pull request, with checks passing, a review comment on a diff line, and the pull request queued to merge" width="800">
</p>

You can also start work from Slack, the [`vespin` CLI](https://vespin.dev/docs/cli),
[Vespin MCP](https://vespin.dev/docs/vespin-mcp) in another harness, or an
[automation](https://vespin.dev/docs/automations) that runs on a schedule, a
GitHub or Sentry event, or a webhook.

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
connection. Where the machine can run VMs (Apple silicon, or Linux with KVM),
each agent gets one of its own. Where it can't, agents run in folders with that
user's tools, logins, and file access. To use the Mac you run the app on, open
**Settings › Your machines** and turn on **Run agents here when picked**. See
[Machines](https://vespin.dev/docs/machines) for how agents are kept apart.

### Use the CLI

With Node.js 20 or newer:

```sh
npm i -g vespin
vespin login
vespin --help
```

## Architecture

Vespin is a TypeScript monorepo built on [Effect](https://effect.website). Most
of the code lives in `packages/`. Each app in `apps/` only holds what's specific
to its platform.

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

### Cloud sandboxes

By default, each agent runs in its own Firecracker VM in the cloud, so you can
steer it from anywhere. We build a base snapshot for each repository, so a new
agent starts on a machine that's already set up. When an agent finishes a
turn, its VM pauses. Your next message picks it back up right where it left
off.

Your integration tokens stay on our server. Agents reach Slack, Linear, Sentry,
and the rest through MCP servers that Vespin hosts, so those tokens never enter
the VM. `git` and `gh` ask our server for a GitHub token only when they need
one.

There are two exceptions. Your repository's setup script starts with a GitHub
token already set, so it can install private dependencies. And the variables
you add under **Cloud environment** are set in every sandbox, so your tests and
dev server can use them.

## Local development

You need Node.js 24 (the version in `.nvmrc`) and the pnpm version pinned in
`package.json`, which `corepack enable` installs. The app runs on an Apple silicon Mac with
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

You can't self-host the backend yet. The apps and the CLI talk to our hosted
service at vespin.dev, which is free to use for now. If you'd rather keep your
code on your own hardware, run your agents on
[your machines](https://vespin.dev/docs/machines).

[PRIVACY.md](PRIVACY.md) explains what we store and where we send it. Please
report vulnerabilities through [SECURITY.md](SECURITY.md), and bugs and feature
requests in [GitHub issues](https://github.com/ReviewStage/vespin/issues).

## License

[Apache License 2.0](LICENSE). Third-party software retains its own licenses;
see [NOTICE](NOTICE). Anthropic's Claude Agent SDK is proprietary and is not
covered by Vespin's license.
