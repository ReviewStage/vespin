<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/brand/assets/logo/logo-dark.svg">
    <img src="packages/brand/assets/logo/logo-light.svg" alt="Vespin" width="360">
  </picture>
</p>

<p align="center">
  A shared workspace for your team and its coding agents.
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
  <img src="apps/docs/images/inbox.png" alt="The Vespin Inbox: asks from coding agents, one open with an agent asking how long an invite link should last">
</p>

## What's Vespin?

Vespin is a Mac and web app for working with coding agents. Describe a task,
let agents work in the cloud or on your own machines, then review and merge
their pull requests in the app.

## Features

- A Chief of Staff that delegates tasks to coding agents and long-lived Managers.
- An Inbox for decisions and reviews, with tasks and sub-tasks agents keep current.
- Pull request reviews, diffs, and checks in the app, with agents responding to GitHub activity.
- Agents on your Claude, Codex, or Google AI plan, or your own API keys.
- Start work from chat, Slack, or the CLI; automate it with schedules, events, and webhooks.
- Shared memory of your team's conventions.

## Get started

1. Download the [Mac app](https://github.com/ReviewStage/vespin/releases/latest)
   (Apple silicon, macOS 14 or newer) or open the [web app](https://vespin.dev/app).
2. Sign in with Google or GitHub. Follow setup to connect an agent plan or API
   key and GitHub. The GitHub App is recommended so agents receive reviews,
   comments, and check results.
3. Tell your Chief of Staff which repository to work in and what to change.
   Answer its questions in chat or the Inbox, then review the pull request.

See [Install](https://vespin.dev/docs/install) for connection options and
[Your first task](https://vespin.dev/docs/quickstart) for a walkthrough.

### Run agents on your own machine

In the Mac app, open **Settings › Your machines** and turn on **Run agents
here when picked** under **This Mac**.

On an Apple silicon Mac without the app, or a Linux machine, run this as the
user who should run agents, without `sudo`:

```sh
curl -fsSL https://vespin.dev/install.sh | sh
```

Open the link it prints, check that the code matches, and approve the connection.
See [Machines](https://vespin.dev/docs/machines) for requirements and permissions.

### Use the CLI

With Node.js 20 or newer:

```sh
npm i -g vespin
vespin login
vespin --help
```

See the [CLI guide](https://vespin.dev/docs/cli) for other installation options
and commands.

## Self-hosting

Self-hosting the backend is not supported. The apps and CLI use the hosted
service at vespin.dev. Agents can run on your own machines in isolated VMs;
when VMs are unavailable, they run in folders with that user's tools, logins,
and file access. See [Machines](https://vespin.dev/docs/machines) for the
isolation model.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for source setup, development commands,
and pull requests. Report bugs and feature requests in
[GitHub issues](https://github.com/ReviewStage/vespin/issues); report
vulnerabilities through [SECURITY.md](SECURITY.md).
[PRIVACY.md](PRIVACY.md) explains what Vespin stores and where it sends it.

## License

[Apache License 2.0](LICENSE). Third-party software retains its own licenses;
see [NOTICE](NOTICE). Anthropic's Claude Agent SDK is proprietary and is not
covered by Vespin's license.
