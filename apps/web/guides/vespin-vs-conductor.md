---
title: Vespin vs Conductor
description: Conductor runs coding agents in worktrees on your Mac. Vespin runs Claude Code and Codex in cloud sandboxes or on your machines, with a shared team workspace. Here's how they differ.
published: 2026-11-30
updated: 2026-11-30
related: [run-coding-agents-in-parallel, where-vespin-agents-run, how-vespin-isolates-coding-agents]
faq:
  - q: Is Conductor still free?
    a: "Its [FAQ](https://www.conductor.build/docs/faq) says it's free for now, and that the team plans to charge at some point for collaboration features. Vespin's app is free too, and so are agents on your own machines. Cloud agents cost sandbox time past the $10 a month each workspace gets."
  - q: What happens to Conductor now that it's joining Meta?
    a: "Conductor [says](https://www.conductor.build/announcement) the app keeps working and it's still developing it, that Conductor Cloud shuts down over the next few weeks, and that something new is coming early next year. Cloud workspaces can be moved to your Mac with **Transfer to local**."
  - q: Can I run both?
    a: Yes. They don't conflict. Conductor works in its own folder under `~/conductor`, and Vespin's agents on your Mac work in worktrees under `~/.vespin`. Both sign in to Claude Code with your own plan or key.
  - q: Does Vespin run Cursor or OpenCode like Conductor does?
    a: No. Vespin runs Claude Code and Codex. If you need Cursor or OpenCode agents, Conductor runs both.
---

Conductor is a Mac app that runs Claude Code, Codex, Cursor, and OpenCode in parallel on your Mac. Vespin runs Claude Code and Codex in a cloud sandbox for each agent, or on your Mac or a Linux machine, and gives your team one shared workspace and inbox. Conductor gives each agent a Git worktree on your Mac. Vespin's cloud agents keep working while your laptop is closed.

We build Vespin, so read this with that in mind. We checked every Conductor fact below on its own pages on November 30, 2026, and we link each one.

## At a glance

| | Conductor | Vespin |
| --- | --- | --- |
| Where agents run | [Your Mac](https://www.conductor.build/docs/faq), with no sandbox | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add |
| Keeps running with the laptop closed | No | Yes, in the cloud |
| Agents | [Claude Code, Codex, Cursor, OpenCode](https://www.conductor.build/docs/faq) | Claude Code, Codex |
| Model billing | Your own logins and keys | Your own Claude or ChatGPT plan, or an API key |
| Price of the tool | [Free for now](https://www.conductor.build/docs/faq) | Free app. Cloud sandbox time past $10 a month per workspace is billed |
| Platforms | Mac | Mac app (Apple silicon), web app, Linux machines for agents |
| Team workspace | Not yet. Paid [collaboration features](https://www.conductor.build/docs/faq) are planned | Yes |
| Parallel work | A [Git worktree](https://www.conductor.build/docs/concepts/git-worktrees) per workspace | A sandbox with its own checkout per cloud agent; a worktree per agent on your machine |
| Source | Not published | Open source, Apache-2.0 |

## Where the agents run

Conductor's [FAQ](https://www.conductor.build/docs/faq) says "Conductor always runs on your Mac" and that "agents run directly on your system without sandboxing", with the same permissions as your user account. That's fast to set up and gives agents everything your Mac has: your simulators, your local database, your tools. It also means agents stop when the Mac sleeps. Conductor Cloud, its hosted option, is [shutting down](https://www.conductor.build/announcement).

Vespin can run an agent in either place. A cloud agent gets its own Linux sandbox with its own checkout and keeps going when you close your laptop. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent on your Mac works in a worktree and can reach what your Mac can. You choose per agent, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Which agents

Conductor ships its own copies of Claude Code and Codex and also runs Cursor and OpenCode, each with its own credentials ([FAQ](https://www.conductor.build/docs/faq)). Vespin runs only Claude Code and Codex. If Cursor or OpenCode is part of how you work, that alone may settle it in Conductor's favor.

## Working alone or as a team

Conductor is built for one developer at one Mac, and it hasn't shipped team features yet. Vespin is built around a shared workspace. Everyone sees the team's tasks and agents, an agent posts to your inbox only when it needs a decision or a review, and a teammate can pick up your agent where it left off. A Slack bot starts agents from a mention, automations start them on a schedule or a GitHub or Sentry event, and a Manager, a long-lived agent, can start and follow other agents for you.

## When Conductor is the better choice

- You work alone on a Mac and want agents next to your editor with no setup.
- The work needs your Mac itself, such as Xcode, a simulator, or local services, and you'd rather not configure a cloud environment.
- You run Cursor or OpenCode agents.
- You want to pay nothing at all for the tool, for now.

## When Vespin is the better choice

- You want agents to keep working after you close the laptop.
- You want each agent isolated in its own sandbox rather than running as you on your Mac.
- Your team wants to see and hand off each other's agents, and answer them from one inbox.
- You want agents started from Slack, a schedule, or a GitHub or Sentry event, not only by hand.
- You work from a browser or a phone as well as your Mac.
