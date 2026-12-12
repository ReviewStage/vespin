---
title: Vespin vs Conductor
description: Conductor runs coding agents on your Mac, and in cloud sandboxes on its Pro, Teams, and Enterprise plans. Vespin runs Claude Code and Codex in cloud sandboxes or on your machines, with one inbox for a team. Here's how they differ.
published: 2026-11-30
updated: 2026-11-30
related: [run-coding-agents-in-parallel, where-vespin-agents-run, how-vespin-isolates-coding-agents]
faq:
  - q: Is Conductor shutting down?
    a: "No. Conductor [joined Meta](https://www.conductor.build/announcement) and first said it would wind down, then reversed that on November 13, 2026: its changelog says [\"Conductor isn't shutting down\"](https://www.conductor.build/changelog/0.94.2-conductor-is-back) and removed the Conductor Cloud shutdown banner. It has shipped new releases since."
  - q: Is Conductor free?
    a: "Its [FAQ](https://www.conductor.build/docs/faq) says it doesn't charge right now and plans to charge for collaboration features at some point. Conductor Cloud has [no extra fee for now](https://www.conductor.build/docs/cloud/faq), with usage-based pricing for cloud compute planned. Vespin's app is free, agents on your own machines cost nothing, and each workspace gets $10 of cloud usage a month, and usage past that needs billing set up."
  - q: Can I run both?
    a: Yes. They don't conflict. Conductor works in its own folder under `~/conductor`, and Vespin's agents on your Mac work in worktrees under `~/.vespin`. Both run Claude Code on your own plan or key.
  - q: Does Vespin run Cursor or OpenCode like Conductor does?
    a: No. Vespin runs Claude Code and Codex. If you need Cursor or OpenCode agents, Conductor runs both.
---

Conductor is a Mac app that runs Claude Code, Codex, Cursor, and OpenCode in parallel, each in its own Git worktree on your Mac, and on its Pro, Teams, and Enterprise plans it can also run them in cloud sandboxes. Vespin runs Claude Code and Codex in a cloud sandbox for each agent, or on your Mac or a Linux machine, and gives your team one shared workspace and inbox. The biggest differences are which agents each runs, where you can use it from, and what a team gets around the agents.

We build Vespin, so read this with that in mind. We checked every Conductor fact below on its own pages on November 30, 2026, and we link each one.

## At a glance

| | Conductor | Vespin |
| --- | --- | --- |
| Where agents run | [Your Mac](https://www.conductor.build/docs/faq), with no sandbox, or a [Vercel sandbox per workspace](https://www.conductor.build/docs/cloud/faq) in Conductor Cloud | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add |
| Keeps running with the laptop closed | In Conductor Cloud | In the cloud, or on a machine that stays on |
| Agents | [Claude Code, Codex, Cursor, OpenCode](https://www.conductor.build/docs/faq) | Claude Code, Codex |
| Model billing | [Your own subscriptions or API keys](https://www.conductor.build/docs/cloud/faq) | Your own Claude or ChatGPT plan, or an API key |
| Price of the tool | [No charge right now](https://www.conductor.build/docs/faq); cloud compute pricing [planned](https://www.conductor.build/docs/cloud/faq) | Free app. $10 of cloud usage a month included per workspace; usage past that needs billing set up |
| Apps | [Mac app and an iPhone app](https://www.conductor.build) | Mac app (Apple silicon) and a web app; Linux machines for agents |
| Team workspace | [Shared workspaces with other Pro users, and multiplayer on Team plans](https://www.conductor.build/docs/cloud/faq), which are invite-only | Yes, in every workspace |
| Git host for cloud work | [GitHub](https://www.conductor.build/docs/cloud/faq) | GitHub |
| Source | Not published | Open source, Apache-2.0 |

## Where the agents run

Conductor's [FAQ](https://www.conductor.build/docs/faq) says local agents "run directly on your system without sandboxing", with the same permissions as your user account, each in a [Git worktree](https://www.conductor.build/docs/concepts/git-worktrees). That gives them everything your Mac has, like your simulators and local services, and they stop when you close the app or the Mac sleeps. In [Conductor Cloud](https://www.conductor.build/docs/cloud/faq), each workspace gets a Vercel sandbox with 4 vCPUs and 8 GB of memory, and its agent can keep working after you close the app.

Vespin can run an agent in either place too. A cloud agent gets its own Linux sandbox with its own checkout. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or on a Linux server you add, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Which agents

Conductor ships its own copies of Claude Code and Codex and also runs Cursor and OpenCode, each with its own credentials ([FAQ](https://www.conductor.build/docs/faq)). Vespin runs only Claude Code and Codex. If Cursor or OpenCode is part of how you work, that alone may settle it in Conductor's favor.

## Working as a team

On Pro, Conductor lets you [share workspaces with other Pro users](https://www.conductor.build/docs/cloud/faq), and its Team plans, which are invite-only, let people in one organization share cloud workspaces and prompt agents together in real time. Its [routines](https://www.conductor.build/changelog/0.85.0-sections-routines-and-a-new-model-picker) start agents on a schedule or on GitHub triggers.

Vespin is built around a shared workspace in every plan. Anyone in the workspace can open a teammate's tasks and agents, an agent posts to your inbox only when it needs a decision, an answer, a to-do done by hand, or a review, and a teammate can fork your agent to carry on with their own plan. A Slack bot starts agents from a mention, automations start them on a schedule or a GitHub or Sentry event, and a Manager, a long-lived agent you hand work to, starts and follows other agents for you. You can open all of it from the Mac app or from a browser, including on a phone.

## When Conductor is the better choice

- You work on a Mac and want agents next to your editor with no setup.
- You run Cursor or OpenCode agents.
- The work needs your Mac itself, such as Xcode, a simulator, or local services.
- You want to pay nothing for the tool for now, cloud included.

## When Vespin is the better choice

- You want one inbox that tells you which agent needs you, across a team.
- You want agents started from a Slack mention or a Sentry issue, as well as a schedule or a GitHub event.
- You want to run agents on a Linux server of your own, or open your work from any browser.
- You want the code to be open source.
