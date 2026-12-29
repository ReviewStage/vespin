---
title: How to run AI coding agents from your phone
description: Start, answer, and check on coding agents from an iPhone or Android phone, in the cloud or on your own Mac, and which app fits which setup.
published: 2026-12-29
updated: 2026-12-29
related: [how-the-vespin-inbox-works, where-vespin-agents-run, run-coding-agents-in-parallel]
faq:
  - q: Does the agent run on my phone?
    a: No. With every app on this page, it runs on a cloud machine or on your own computer. The phone is the remote.
  - q: Do I have to leave my computer on?
    a: Only if the agent runs on it. Cloud agents keep going with your laptop closed.
  - q: Is there a Vespin app for iPhone or Android?
    a: The iPhone and iPad app is a beta you install through [TestFlight](https://testflight.apple.com/join/GFCeHZ9K), and it needs iOS 26 or later. There is no Android app. On Android, open [vespin.dev/app](https://vespin.dev/app) in the browser.
  - q: Can I use Claude Code or Codex from my phone without another tool?
    a: Yes. Claude Code is in the Code tab of the Claude app, and Codex is in the ChatGPT app. Both apps are on iPhone and Android, and both reach cloud sessions and sessions on your own computer.
  - q: Can I approve an agent's commands from my phone?
    a: "Yes, in Vespin and in several of the other apps here, including ChatGPT, Antigravity, and Claude Code through Remote Control. In Vespin, an agent asks only if you set its permissions to **Ask for approval** or **Approve for me**. New agents start on **Full access**, which never asks."
---

There are two ways to run a coding agent from your phone: start it in the cloud, or pair your phone with a computer you leave on. The Claude and ChatGPT apps do both, for their own agents. Conductor, Orca, Paseo, T3 Code, and Vespin run agents from more than one vendor.

We build Vespin. If you only use one agent, its vendor's app is probably the better choice.

## Cloud or your own computer

Use the cloud if the code is on GitHub and the agent can install what it needs. It keeps working with your phone locked and your laptop closed.

Use your own computer if the work needs Xcode, a local database, or changes you haven't pushed. The catch is that the computer has to stay awake and online. A MacBook normally sleeps when you close the lid, and the agent stops with it. Pair the phone before you leave, because most of these apps start setup on the computer.

## Phone apps for coding agents

| App | Phones | Agents | Runs in the cloud | Runs on your computer |
| --- | --- | --- | --- | --- |
| [Claude](https://code.claude.com/docs/en/mobile) | iPhone, Android | Claude Code | Yes | Yes, with Remote Control |
| [ChatGPT](https://learn.chatgpt.com/docs/mobile) | iPhone, Android | Codex | Yes | Mac or Windows, through the desktop app |
| [GitHub Mobile](https://docs.github.com/en/copilot/how-tos/use-copilot-agents/cloud-agent/use-cloud-agent-on-mobile) | iPhone, Android | Copilot | Yes | Yes, from [Copilot CLI](https://docs.github.com/en/copilot/concepts/agents/copilot-cli/about-remote-control) |
| [Grok Build](https://docs.grok.com/build/agents-window/cloud-agent/mobile) | iPhone, Android | Grok Build | Yes | Yes, with Remote Control |
| [Antigravity](https://antigravity.google/docs/mobile/overview/) | iPhone, Android | Antigravity | Yes | Mac, Windows, or Linux |
| [Devin](https://apps.apple.com/us/app/devin/id6803634474) | iPhone, [Android](https://play.google.com/store/apps/details?id=ai.cognition.devin) | Devin | Yes | Not listed for the app |
| [Conductor](https://apps.apple.com/us/app/conductor-build/id6791228564) | iPhone | Claude Code, Codex, more | Yes | [A paired Mac](https://www.conductor.build/docs/reference/remote-control) |
| [Orca](https://orca.dev/docs/mobile) | iPhone, Android | Claude Code, Codex, any CLI agent | On a server you set up | Mac, Windows, or Linux |
| [Paseo](https://paseo.sh/docs) | iPhone, Android | Claude Code, Codex, OpenCode, more | On a server you set up | Mac, Windows, or Linux |
| [T3 Code](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md) | iPhone, Android | Claude Code, Codex, OpenCode, more | On a server you set up | Mac, Windows, or Linux |
| Vespin | iPhone beta; Android in the browser | Claude Code, Codex, Antigravity, Grok Build | Yes | Mac or Linux |

We checked this table on December 29, 2026, against each company's docs, site, or store listing.

## Apps for one agent

Claude Code is in the Code tab of the [Claude app](https://code.claude.com/docs/en/mobile). Start a cloud session on a GitHub repository, or run `claude remote-control` on your computer and pick that session from the same tab. [Remote Control](https://code.claude.com/docs/en/remote-control) needs a Pro, Max, Ultra, Team, or Enterprise plan and doesn't work with an API key. It can push a notification when Claude needs a decision or a permission.

Codex is in the [ChatGPT app](https://learn.chatgpt.com/docs/mobile). It runs in the cloud or on a Mac or Windows PC. You [pair the computer](https://learn.chatgpt.com/docs/remote-connections) from the ChatGPT desktop app, so the Codex CLI alone isn't enough. You can approve commands and read diffs from the phone.

Copilot is in GitHub Mobile. Assign it an issue and it pushes its changes to the repository. If your work already lives in GitHub issues, use this.

Grok Build can review and merge pull requests in its app. Cloud agents need the [Premium plan or higher](https://grok.com/pricing).

Antigravity got its iPhone app this month. Cloud agents work on [every personal plan](https://antigravity.google/docs/mobile/overview/), including the free one. The app isn't available in the European Economic Area, the UK, or Switzerland.

## Apps for several agents

Conductor's iPhone app controls its cloud workspaces and the local ones on a Mac you pair by QR code. Conductor has to be open on that Mac. There's no Android app. Its [FAQ](https://www.conductor.build/docs/cloud/faq) lists cloud workspaces and the mobile app under the Pro plan. If you already use Conductor on your Mac, start here.

Orca, Paseo, and T3 Code are open source and have native iPhone and Android apps. They connect to agents on your own machines, including a server that stays on, and your phone doesn't have to be on the same network. Pick one of these over Vespin if you want a native Android app or don't want a hosted service.

## Vespin on your phone

Vespin is a Slack-style workspace with an inbox for the decisions your agents need from you. On an iPhone or iPad, install the beta from [TestFlight](https://testflight.apple.com/join/GFCeHZ9K). It isn't in the App Store yet. On Android, use [vespin.dev/app](https://vespin.dev/app) in the browser. Both open the same workspace as the Mac app.

Connect a model plan or API key and GitHub first. [Install](https://vespin.dev/docs/install) has the steps.

### Start an agent

Message your Chief of Staff, an agent that hands the work to other agents. Or start one yourself: write the task, pick a model, and send it. Agents run in the cloud unless you pick another machine, so you can close the app.

### Run it on your Mac

At the Mac, before you leave:

1. In the Mac app, open **Settings › Your machines** and turn on **Run agents here when picked**.
2. If macOS asks, allow Vespin in **System Settings › General › Login Items**.
3. Leave the Mac awake, online, and logged in.

Then pick the Mac under **Machine** when you start an agent from your phone. If the Mac goes offline, its agents can't take messages until it's back. A Linux server works too, and [Machines](https://vespin.dev/docs/machines) covers adding one.

### Answer the inbox

Open **Catch up** on the Home screen. It shows what's waiting on you, one card at a time. Pick an option or write a reply and tap **Send**, or tap **Skip** to come back to it. [How the Vespin Inbox works](how-the-vespin-inbox-works.md) covers each kind of ask.

The iPhone app sends a push notification for each ask, with a decision's options in it. The web app can't notify you once it's closed. If you're on Android and need alerts, use one of the native apps above.

### Approve commands

Command approvals are separate from the inbox. They show up in the agent's transcript with **Allow** and **Deny**, and only if the agent's [permission mode](https://vespin.dev/docs/permissions) asks. New agents start on **Full access**, which never asks. A request doesn't time out, but it expires when the agent's turn ends.

### Review and merge

You can read the transcript, check CI, and merge the pull request from your phone. The web app shows the changed files. The iPhone app sends you to GitHub for the diff. We'd save a big diff for a bigger screen.

## Which one to use

One agent: its vendor's app. Several agents on your own machines: Orca, Paseo, or T3 Code. Already on Conductor with an iPhone: Conductor.

Use Vespin if you want Claude Code, Codex, and Antigravity in the cloud or on your Mac, with one inbox your team can answer. It's free, Apache-2.0, and runs on your own plans or API keys. The iPhone app is still a beta, and Android is browser only.
