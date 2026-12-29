---
title: "Claude Code session managers compared: tmux, desktop apps, and cloud workspaces"
description: What tmux, Claude Code's agent view, Conductor, Orca, Paseo, T3 Code, Capy, and Vespin each do for running several Claude Code sessions, and what they cost.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud]
faq:
  - q: Does Claude Code have a built-in session manager?
    a: Yes. Run `claude agents` to open [agent view](https://code.claude.com/docs/en/agent-view), a terminal screen that lists your background sessions and shows which ones need input. It's a research preview, and the sessions run on your machine.
  - q: Do sessions keep running when I close my laptop?
    a: Only if they run somewhere else. A session on your laptop pauses when the laptop sleeps, whichever app started it. Put it on a server that stays on, or in a cloud sandbox, and it keeps going.
  - q: Can I use my Claude plan with these tools?
    a: Yes. All of them can run on a Claude subscription. Ten sessions use up its limits [about ten times as fast as one](https://code.claude.com/docs/en/agent-view#limitations).
  - q: Is Conductor shutting down?
    a: No. Conductor announced in November 2026 that it was joining Meta and closing its cloud service, then [reversed the shutdown](https://www.conductor.build/changelog/0.94.2-conductor-is-back). The Mac app and the cloud service are both still available.
  - q: Which session managers are open source?
    a: Orca and T3 Code are MIT. Paseo and Vespin are Apache-2.0. tmux is open source too, under the ISC license.
---

For two or three Claude Code sessions, use `tmux` with git worktrees, or Claude Code's own agent view. For more than that on your own computer, use a desktop app: Conductor, Orca, Paseo, or T3 Code. If you want sessions to run with your laptop closed and an agent to hand out the work, look at Capy or Vespin.

We build Vespin. We haven't ranked these, and the facts about the others come from their own sites, docs, and repositories, read on December 29, 2026.

## The tools side by side

| Tool | Runs sessions on | How you find the one waiting on you | Price of the tool | License |
| --- | --- | --- | --- | --- |
| [tmux](https://github.com/tmux/tmux) and worktrees | Any machine with a shell | You check each window | Free | ISC |
| [Agent view](https://code.claude.com/docs/en/agent-view) | Your machine | A **Needs input** group in the terminal | Included with Claude Code | Proprietary |
| [Conductor](https://www.conductor.build) | Your Mac, or its cloud | The sidebar marks sessions that need input | Free app; cloud needs a Pro, Team, or Enterprise plan | None published |
| [Orca](https://orca.dev) | Mac, Windows, Linux, SSH hosts, VMs in your cloud account | A feed of agent events, and phone alerts | Free | MIT |
| [Paseo](https://paseo.sh) | Mac, Windows, Linux, your servers | Workspaces grouped by status | Free; hosted Hub is free for one seat, then $15 per seat a month | Apache-2.0 |
| [T3 Code](https://t3.codes) | Mac, Windows, Linux, your servers | Threads marked **Needs you**, and phone alerts | Free | MIT |
| [Capy](https://capy.ai) | Its cloud, or your own computers | A **Needs you** card in the chat | Free on your computers; cloud plans from $20 a month per organization | Hosted service |
| [Vespin](https://vespin.dev) | Its cloud, your Mac, or a Linux server | An inbox of decisions and to-dos | Free | Apache-2.0 |

You pay for the model separately, through your Claude plan or an API key. Capy's paid plans include some model usage.

## tmux and a worktree script

Each session needs its own checkout, or two of them will edit the same files. Claude Code makes the worktree for you with [`--worktree`](https://code.claude.com/docs/en/worktrees), so the script is short:

```sh
#!/bin/sh
# usage: ./agent.sh fix-login
tmux new-session -d -s "$1" "claude --worktree $1"
```

Run it from the repository once per task. `tmux ls` lists the sessions, `tmux attach -t fix-login` opens one, and `Ctrl-b d` leaves it running. Run `claude` in the repository once first, since `--worktree` won't start in a directory you haven't trusted.

A new worktree holds only tracked files. List the ignored ones you need, such as `.env`, in a [`.worktreeinclude`](https://code.claude.com/docs/en/worktrees#copy-gitignored-files-into-worktrees) file and Claude Code copies them over.

This works over SSH, on any server, with nothing else to install. The catch is that tmux doesn't know what an agent is. A session that finished an hour ago and one waiting for permission look the same in `tmux ls`.

## Agent view, built into Claude Code

`claude agents` opens [agent view](https://code.claude.com/docs/en/agent-view), one terminal screen that groups background sessions by state. Start a session there, or from the shell with `claude --bg "fix the flaky login test"`. A background session moves into its own worktree before it edits files, and it keeps running after you close the terminal.

Try this before you install anything. It only runs Claude Code, it's still a research preview, and its sessions stop when the machine shuts down. Deleting a session in agent view also deletes the worktree Claude made for it, including uncommitted changes.

## Desktop session managers

All four of these run Claude Code and Codex side by side, can give each task its own worktree, and show you the diff. They differ in where they run and what else they do.

### Conductor

[Conductor](https://www.conductor.build/docs) is a Mac app. Each workspace gets a branch, a worktree, a terminal, and a diff, and its Checks tab tracks CI, comments, and to-dos up to the merge. It also runs OpenCode, Muse Code, Antigravity, and Cursor.

Local sessions end when you close the app. [Cloud workspaces](https://www.conductor.build/docs/cloud/faq) keep running without it, on a Pro, Team, or Enterprise plan. Team is invite-only, and cloud compute has no extra charge for now, though Conductor plans to add usage-based pricing. An [iPhone app](https://apps.apple.com/us/app/conductor-build/id6791228564) can control sessions, but there's no Windows or Linux app.

### Orca

[Orca](https://orca.dev/docs) runs on macOS, Windows, and Linux, and works with any agent that has a CLI. It has the most [places to run a session](https://orca.dev/docs/ways-to-run) of the four: your computer, an SSH host, a server running Orca, or a VM per workspace in your own cloud account. Orca doesn't sell hosting.

[Orca Bots](https://orca.dev/docs/bots) keep a memory, run on a schedule, take work from Slack, GitHub, and Linear, and wait for you when they need a decision. A bot lives on one computer and works only while that computer is awake. The phone app is in beta.

### Paseo

[Paseo](https://paseo.sh/docs) runs a background server on each machine you own. The desktop, phone, web, and command-line clients all connect to it, so it suits people who keep agents on a home server or a VPS. No account is required.

[Paseo Hub](https://paseo.sh/hub) is a separate service that starts agents from Slack, GitHub, Linear, Discord, or a schedule. You can host it yourself for free. The agents still run on your machines, so one of them has to be on.

### T3 Code

[T3 Code](https://github.com/pingdotgg/t3code) puts the agents already signed in on your computer behind one interface on desktop, web, iOS, and Android. You can switch models in the middle of a thread, or have Claude hand a task to Codex.

The phone and web apps are remote controls. [The host has to stay awake](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md) while agents work, so leave it on a desktop or a server if you want to close your laptop.

## Workspaces where an agent runs the sessions

With the tools above, you usually start each session and read its result. Capy and Vespin add a long-lived agent that does that part. You tell it what you want, it starts the coding agents, and it comes back when something needs you. Both run agents in the cloud or on your own machines, and both work from Slack.

Anthropic has its own version of this. [Projects](https://code.claude.com/docs/en/claude-projects) lets Claude split work into parallel cloud sessions from one conversation and list the ones waiting on you. It's in public beta, runs only Claude, and works with repositories on github.com.

### Capy

Capy calls its long-lived agent a [Captain](https://docs.capy.ai/captains). A Captain runs a crew of threads, tracks their work as issues, and keeps its plan and rules between tasks. Decisions show up under the message that asked, and other requests go in a **Needs you** card. From Slack, you can message a Captain by name.

Capy runs its own agent, not the Claude Code CLI. A connected Claude Pro or Max plan goes through [Anthropic's Claude Agent SDK](https://docs.capy.ai/models-and-pricing#subscriptions). [Pricing](https://capy.ai/pricing) is per organization with unlimited members. The $20 plan includes 30,000 machine minutes, which is 7,500 minutes on the default machine, and $20 of model usage.

### Vespin

Vespin is a Slack-style workspace with a decision inbox. Your Chief of Staff takes requests and delegates them, and [managers](https://vespin.dev/docs/managers) each own an area, such as releases or the backend, and remember it between tasks. They start Claude Code, Codex, Antigravity, or Grok Build agents, each cloud agent in its own sandbox. Decisions and to-dos go to [the inbox](https://vespin.dev/docs/inbox), so you don't have to open every transcript.

It's free and [open source](https://github.com/ReviewStage/vespin). It has a Mac app for Apple silicon and a web app, and the iPhone app is [a TestFlight beta](https://testflight.apple.com/join/GFCeHZ9K).

It's also more to set up than a desktop app: you connect GitHub and a model plan before the first task. It only works with GitHub repositories. If you like to read every line as an agent works, a manager in the middle may get in your way.

## Check the permission default

A worktree keeps sessions out of each other's files. It doesn't stop an agent from reading or changing anything else on your computer.

[Orca](https://orca.dev/docs/agents/supported), [T3 Code](https://github.com/pingdotgg/t3code/blob/main/docs/user/permission-modes.md), and [Vespin](https://vespin.dev/docs/permissions) all start new agents without approval prompts, and all three let you change that. If you run any of these on your own computer, look at that setting before you start ten agents.

## Which one to pick

| If you | Look at |
| --- | --- |
| Run two or three sessions, or work over SSH | tmux, or agent view |
| Use only Claude Code and want nothing new to install | Agent view, or Projects for cloud sessions |
| Work on a Mac and want a review and merge flow | Conductor |
| Use Windows or Linux, or want sessions on your own cloud VMs | Orca |
| Keep agents on your own servers | Paseo |
| Want to steer the agents on your computer from your phone | T3 Code, Orca, or Paseo |
| Want an agent to run the others, with model usage in the price | Capy |
| Want an agent to run the others, open source, on your own plan | Vespin |

For more local apps and each vendor's own cloud, see [our guide to running coding agents in parallel](run-coding-agents-in-parallel.md).
