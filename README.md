<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/brand/assets/logo/logo-dark.svg">
    <img src="packages/brand/assets/logo/logo-light.svg" alt="Vespin" width="360">
  </picture>
</p>
<p align="center">
  The unified workspace for teams and agents.
</p>
<p align="center">
  <a href="https://github.com/ReviewStage/vespin/actions/workflows/ci.yml?query=event%3Amerge_group"><img src="https://github.com/ReviewStage/vespin/actions/workflows/ci.yml/badge.svg?event=merge_group" alt="CI"></a>
  <a href="https://github.com/ReviewStage/vespin/releases/latest"><img src="https://img.shields.io/github/v/release/ReviewStage/vespin?label=release" alt="Latest release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-Apache%202.0-blue" alt="License: Apache 2.0"></a>
</p>
<p align="center">
  <a href="https://vespin.dev">Website</a> - <a href="https://vespin.dev/docs">Docs</a> - <a href="https://github.com/ReviewStage/vespin/releases/latest">Download</a> - <a href="https://vespin.dev/app">Web app</a> - <a href="CHANGELOG.md">Changelog</a>
</p>
<p align="center">
  <img src=".github/assets/inbox.png" alt="The Vespin Inbox: threads from coding agents, one open with an agent asking you to approve its direction">
</p>

## What's Vespin?

Vespin is where your team and its coding agents work through every task
together. You plan tasks, agents like Claude Code and Codex do the work in the
cloud or on your own machines, and you review and merge their pull requests.

## Features

- A Chief of Staff: one chat for all your work, which sets up Managers and hands them work.
- Managers: long-lived agents that own an area, like releases or the backend, and start coding agents on it.
- One inbox, where agents post only when they need a decision, an answer, or your review.
- Tasks with descriptions, sub-tasks, and statuses your agents keep current.
- Pull requests that agents open and keep green, reviewed in the app.
- Start agents from Slack by mentioning @Vespin in a thread, or from the `vespin` CLI.
- Agents run on your Claude, Codex, or Google AI plan, or on your own API keys.
- Agents run in a cloud sandbox or on your own Macs and Linux machines.
- Automations that start agents on a schedule, on GitHub and Sentry events, or from a webhook.
- Memory of your team's conventions, like how you name branches.

## Get started

Download the [Mac app](https://github.com/ReviewStage/vespin/releases/latest)
(Apple silicon, macOS 14 or newer) or open [vespin.dev/app](https://vespin.dev/app).
Sign in, then connect GitHub in Settings › Workspace.

To run agents on a Mac or Linux machine of your own, run this on it as the
user who should run them, then approve the code it prints
([docs](https://vespin.dev/docs/machines)):

```sh
curl -fsSL https://vespin.dev/install.sh | sh
```

To install the CLI:

```sh
npm i -g vespin
```

See the [docs](https://vespin.dev/docs) for the rest.

## Self-hosting

The backend can't be self-hosted yet: the apps sign in to the hosted service
at vespin.dev. You can run the agents themselves on your own machines, where
they use that machine's tools and logins.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). To report a vulnerability, see
[SECURITY.md](SECURITY.md). [PRIVACY.md](PRIVACY.md) lists what Vespin stores
and where it sends it.

## License

[Apache License 2.0](LICENSE). Hosted agents run Claude Code through
Anthropic's Claude Agent SDK, which is proprietary and not covered by this
license.
