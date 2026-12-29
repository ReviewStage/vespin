---
title: Conductor alternatives for running coding agents
description: Conductor isn't shutting down. Here's when to stay with it, and what to use for open source, Windows, Linux, cloud agents, or a team.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, where-vespin-agents-run]
faq:
  - q: Is Conductor shutting down?
    a: No. It announced a wind-down on November 4, 2026, when it joined Meta, and [called it off on November 13](https://www.conductor.build/changelog/0.94.2-conductor-is-back).
  - q: Does Conductor run on Windows or Linux?
    a: "Not yet, according to its [install page](https://www.conductor.build/docs/installation). Orca, Paseo, T3 Code, and Capy have desktop apps for both."
  - q: Which alternatives are open source?
    a: Orca, T3 Code, and Paradev are MIT. Paseo and Vespin are Apache-2.0.
  - q: Can I use my Claude or ChatGPT plan?
    a: Yes, in every tool on this page, Conductor included.
  - q: How do I get my work out of Conductor?
    a: Push your branches and check them out in the new tool. For a cloud workspace, right-click it and choose **Transfer to local** first. **Settings → Account → Export data** downloads an archive of the rest. Conductor covers both in [its announcement](https://www.conductor.build/announcement).
---

Conductor isn't shutting down. It joined Meta on November 4, 2026 and [announced a wind-down](https://www.conductor.build/changelog/0.93.0-conductor-is-joining-meta): the cloud would go off on November 20, and the Mac app would get updates until early 2027. On November 13 it shipped 0.94.2, ["Conductor is back"](https://www.conductor.build/changelog/0.94.2-conductor-is-back), and dropped the plan. The Mac app and Conductor Cloud have had [regular releases](https://www.conductor.build/changelog) since, and the [iPhone app](https://apps.apple.com/us/app/conductor-build/id6791228564) is still in the App Store.

So you don't have to switch. If you want to anyway, use Orca, Paseo, or T3 Code for an open-source app on your own machines, and Capy, Paradev, or Vespin for hosted cloud agents. We build Vespin.

| Tool | Desktop app | Cloud agents | Price for the tool | License |
| --- | --- | --- | --- | --- |
| [Conductor](https://www.conductor.build) | Mac | Yes, on Pro and up | Free app; no Pro price in its docs | None published |
| [Orca](https://github.com/stablyai/orca) | Mac, Windows, Linux | In your own cloud account | Free | MIT |
| [Paseo](https://github.com/getpaseo/paseo) | Mac, Windows, Linux | On servers you run | Free; hosted Hub Pro $15 per seat a month | Apache-2.0 |
| [T3 Code](https://github.com/pingdotgg/t3code) | Mac, Windows, Linux | On servers you run | Free | MIT |
| [Capy](https://capy.ai) | Mac, Windows, Linux | Yes, on paid plans | Free on your computers; from $20 a month per organization | Not open source |
| [Paradev](https://github.com/ParadevAI/Paradev) | Mac; Linux experimental | Yes, on paid plans | Free locally; from $20 per user a month | MIT |
| [Vespin](https://github.com/ReviewStage/vespin) | Apple silicon Mac; web app elsewhere | Yes | Free | Apache-2.0 |

We checked these on December 29, 2026. Prices are month to month and leave out what you pay for the model.

## Stay with Conductor if it works for you

It's a [free](https://www.conductor.build/docs/reference/harnesses) Mac app that runs Claude Code, Codex, OpenCode, Muse Code, Antigravity, and Grok Build (listed there as Cursor) on your own plans or keys. Conductor Cloud keeps agents running with your laptop closed, and teammates can [prompt in the same chat](https://www.conductor.build/docs/cloud/collaboration). If that covers what you do, stay.

Leave if you need Windows or Linux, want the source code, or don't want a tool Meta owns. Check two limits if you're buying for a team: Team plans are [invite-only](https://www.conductor.build/docs/cloud/faq), and cloud workspaces only take GitHub repositories.

## Open source, Windows, and Linux

Orca, Paseo, and T3 Code all have iOS and Android apps, and all use the agents you've already signed in to.

[Orca](https://orca.dev) runs any agent that works in a terminal. Try it first if you have half-finished work in Conductor, because it can [open your existing worktrees](https://orca.dev/docs/migrate-from-conductor), uncommitted changes included. Agents can also run over SSH or in a [VM on your own cloud account](https://orca.dev/docs/ways-to-run). Orca doesn't sell hosting, so setting that up is on you.

[Paseo](https://paseo.sh/docs) runs a server on each of your machines, and you reach them all from one app. No account, no telemetry. Pick it if your agents live on a home server or a dev box.

[T3 Code](https://t3.codes) lets you change models in the middle of a thread. A free account [links up to three host machines](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md) to your phone. The host has to stay awake while agents work.

## Hosted cloud agents

[Capy](https://capy.ai) gives each cloud thread its own Linux VM. You pay [per organization, not per seat](https://capy.ai/pricing), and paid plans include some machine time and model usage, so adding people doesn't raise the base price. It also takes [your own Claude, ChatGPT, or Copilot plan](https://docs.capy.ai/models-and-pricing). It isn't open source.

[Paradev](https://paradev.com) used to be called Superset. Like Conductor, it has a desktop app for local worktrees and [cloud workspaces on paid plans](https://paradev.com/pricing). Unlike Conductor, it's open source. There's no Windows app yet.

Vespin runs each cloud agent in its own sandbox, on your Claude, ChatGPT, or Google AI plan or an API key. It's free. Without an Apple silicon Mac you use the [web app](https://vespin.dev/app).

## Starting agents from Slack

[Orca Bots](https://orca.dev/docs/bots) run on one person's computer. Teammates you add can ask a bot for work, but it [runs with your access](https://orca.dev/docs/bots/security), so be careful who you add.

[Paseo Hub](https://paseo.sh/hub) starts agents on your team's machines from Slack, Linear, GitHub, or Discord. Hosting it yourself is free.

[Capy](https://docs.capy.ai/integrations/slack) starts a cloud thread when you mention it and syncs the replies. In [Vespin](https://vespin.dev/docs/slack), a mention goes to your Chief of Staff, a bot that starts agents for you and answers in the thread.

## One agent that runs the others

Reading every transcript stops working after a few agents. Four of these tools have a long-lived agent that hands out the work and asks you when it's stuck.

Conductor added [Conductors](https://www.conductor.build/changelog/0.107.0-introducing-conductors) on December 18. Capy has [Captains](https://docs.capy.ai/captains), and you make one per area or feature. Orca Bots keep a list of their jobs and ask you on the one that needs an answer.

Vespin is a Slack-style workspace built around this. Your Chief of Staff delegates to [managers](https://vespin.dev/docs/managers), which each own an area of the codebase and remember what they learn about it. Their questions go to [one decision inbox](how-the-vespin-inbox-works.md) instead of a chat per agent. That's a lot of setup for two agents. Use T3 Code or Conductor for that.

Vespin runs Claude Code, Codex, Antigravity (listed in the app as Gemini), and Grok Build. If you need OpenCode or Muse Code, use one of the others. For more tools, see [our guide to running agents in parallel](run-coding-agents-in-parallel.md).
