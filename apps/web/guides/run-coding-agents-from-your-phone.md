---
title: How to run AI coding agents from your phone
description: Run Claude Code, Codex, and other coding agents from an iPhone or Android phone, in the cloud or on your own computer.
published: 2026-12-29
updated: 2026-12-29
related: [how-the-vespin-inbox-works, where-vespin-agents-run, run-coding-agents-in-parallel]
faq:
  - q: Does the agent run on my phone?
    a: No. With every app on this page, it runs on a cloud machine or on your own computer. The phone is the remote.
  - q: Do I have to leave my computer on?
    a: Only if the agent runs on it. Cloud agents keep going with your laptop closed.
  - q: Is there a Vespin app for iPhone or Android?
    a: The iPhone and iPad app is a beta on [TestFlight](https://testflight.apple.com/join/GFCeHZ9K) (iOS 26 or later). There's no Android app yet; on Android, open [vespin.dev/app](https://vespin.dev/app) in the browser.
  - q: Can I use Claude Code or Codex from my phone without another tool?
    a: Yes. Claude Code is in the Code tab of the Claude app, and Codex is in the ChatGPT app. Both apps are on iPhone and Android and reach cloud sessions as well as sessions on your computer.
  - q: Can I approve an agent's commands from my phone?
    a: "Yes, in Vespin, ChatGPT, Antigravity, and Claude Code via Remote Control. In Vespin, an agent only asks if you set its permissions to **Ask for approval** or **Approve for me**. New agents default to **Full access**, which never asks."
---

You can run a coding agent from your phone in two ways: spin it up in the cloud, or connect your phone to a computer you leave on. The Claude and ChatGPT apps do both for their own agents. Conductor, Orca, Paseo, T3 Code, and Vespin run agents from multiple vendors.

We build Vespin. If you only use one agent, use its vendor's app instead.

## Cloud or your own computer

Use the cloud if the repo is on GitHub and the agent can install its dependencies. It keeps running with your phone locked and your laptop closed.

Use your own computer if you need Xcode, a local database, or unpushed changes. That computer has to stay awake and online. Close a MacBook lid and the agent stops with it. Pair your phone before you leave, since most of these apps start setup on the computer.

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

Checked December 29, 2026, against each app's docs, site, or store listing.

## Apps for one agent

Claude Code is in the Code tab of the [Claude app](https://code.claude.com/docs/en/mobile). Start a cloud session on a GitHub repo, or run `claude remote-control` on your computer and pick that session from the same tab. [Remote Control](https://code.claude.com/docs/en/remote-control) requires a Pro, Max, Ultra, Team, or Enterprise plan and doesn't work with an API key. It sends push notifications when Claude needs a decision or permission.

Codex is in the [ChatGPT app](https://learn.chatgpt.com/docs/mobile). It runs in the cloud or on a Mac or Windows PC. You [pair the computer](https://learn.chatgpt.com/docs/remote-connections) from the ChatGPT desktop app, so the Codex CLI alone isn't enough. You can approve commands and read diffs from the phone.

Copilot is in GitHub Mobile. Assign it an issue and it pushes changes to the repo. Good fit if your work already lives in GitHub issues.

Grok Build lets you review and merge pull requests in its app. Cloud agents require the [Premium plan or higher](https://grok.com/pricing).

Antigravity launched its iPhone app in December 2026. Cloud agents work on [every personal plan](https://antigravity.google/docs/mobile/overview/), including the free one. The app isn't available in the European Economic Area, the UK, or Switzerland.

## Apps for several agents

Conductor's iPhone app controls its cloud workspaces and local workspaces on a Mac paired by QR code (Conductor has to stay open on that Mac). No Android app. Its [FAQ](https://www.conductor.build/docs/cloud/faq) lists cloud workspaces and the mobile app under the Pro plan. If you already use Conductor on your Mac, use this.

Orca, Paseo, and T3 Code are open source with native iPhone and Android apps. They connect to agents on your own machines or an always-on server from any network. Pick one of these over Vespin if you want a native Android app or want to avoid a hosted service.

## Vespin on your phone

Vespin is a Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff bot that delegates work to a team of agents. On iPhone or iPad, install the beta from [TestFlight](https://testflight.apple.com/join/GFCeHZ9K) (not in the App Store yet). On Android, open [vespin.dev/app](https://vespin.dev/app) in the browser. Both connect to the same workspace as the Mac app.

Connect GitHub and a model plan or API key first. [Install](https://vespin.dev/docs/install) has the steps.

### Start an agent

Message your Chief of Staff and let it delegate the work to other agents. Or start an agent directly: write the task, pick a model, and send it. Agents run in the cloud by default, so you can close the app.

### Run it on your Mac

At the Mac, before you leave:

1. In the Mac app, open **Settings › Your machines** and turn on **Run agents here when picked**.
2. If macOS asks, allow Vespin in **System Settings › General › Login Items**.
3. Leave the Mac awake, online, and logged in.

Then pick your Mac under **Machine** when you start an agent from your phone. If the Mac goes offline, its agents pause until it's back. Linux servers work too; see [Machines](https://vespin.dev/docs/machines).

### Answer the inbox

Open **Catch up** on the Home screen to go through what's waiting on you, one card at a time. Pick an option or type a reply and tap **Send**, or tap **Skip** to come back later. [How the Vespin Inbox works](how-the-vespin-inbox-works.md) covers each ask type.

The iPhone app sends push notifications for each ask, including decision options. The web app can't notify you once closed. If you're on Android and need push alerts, use one of the native apps above.

### Approve commands

Command approvals are separate from the inbox. They appear in the agent's transcript with **Allow** and **Deny** when the agent's [permission mode](https://vespin.dev/docs/permissions) requires approval. New agents default to **Full access**, which never asks. Requests don't time out, though they expire if the agent's turn ends.

### Review and merge

You can read the transcript, check CI, and merge the pull request from your phone. The web app renders changed files; the iPhone app opens the diff on GitHub. Save big diffs for a laptop.

## Which one to use

One agent: its vendor's app. Multiple agents on your own machines: Orca, Paseo, or T3 Code. Already on Conductor with an iPhone: Conductor.

Use Vespin if you want Claude Code, Codex, and Antigravity in the cloud or on your Mac, with one decision inbox your whole team can answer. Free, Apache-2.0, brings your own plans or API keys. Trade-offs: the iPhone app is still in TestFlight beta, and Android is browser only.
