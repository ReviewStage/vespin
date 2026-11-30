---
title: Vespin vs Claude Code on the web
description: Claude Code on the web runs Claude Code in Anthropic's cloud on your Claude plan. Vespin runs Claude Code and Codex side by side, in the cloud or on your machines, for a team. Here's how they differ.
published: 2026-11-30
updated: 2026-11-30
related: [run-claude-code-in-the-cloud, run-coding-agents-in-parallel, where-vespin-agents-run]
faq:
  - q: Does Vespin use Claude Code on the web under the hood?
    a: No. Vespin runs the Claude Code CLI in its own sandboxes and signs it in with a token from `claude setup-token` or an Anthropic API key. Both count toward your Claude plan's usage limits the same way.
  - q: Can I use an API key?
    a: "In Vespin, yes. Anthropic's cloud sessions need a claude.ai sign-in: the docs say `claude --cloud` and `--teleport` don't work with an API key or a Console sign-in ([troubleshooting](https://code.claude.com/docs/en/claude-code-on-the-web#unable-to-get-organization-uuid))."
  - q: Which one is cheaper?
    a: "For Claude Code alone, Anthropic's. Cloud sessions come with Pro, Max, Ultra, and Team plans with [no separate charge for the VM](https://code.claude.com/docs/en/claude-code-on-the-web). Vespin's app is free, but cloud sandbox time past $10 a month per workspace is billed. Agents on your own machines cost nothing extra."
  - q: My code is on GitLab. Does either work?
    a: "Neither fully. Anthropic's [limitations](https://code.claude.com/docs/en/claude-code-on-the-web#limitations) say cloning and pull requests need GitHub, though you can upload a bundle from another host and get no push back. Vespin works only with GitHub."
---

Claude Code on the web is Anthropic's own way to run Claude Code in the cloud, included with paid Claude plans. Vespin runs Claude Code and OpenAI's Codex side by side, in a cloud sandbox for each agent or on your own machines, in one workspace your team shares. If Claude Code is the only agent you use, Anthropic's version costs nothing extra and asks less of you. Vespin is for when you want Codex beside it, agents on your own machines, or a team inbox over all of it.

We build Vespin, so we have a stake in this. We checked every Anthropic fact below on its own pages on November 30, 2026, and we link each one.

## At a glance

| | Claude Code on the web | Vespin |
| --- | --- | --- |
| Where agents run | An [Anthropic-managed VM](https://code.claude.com/docs/en/claude-code-on-the-web#security-and-isolation), or your organization's self-hosted environment | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add |
| Agents | Claude Code | Claude Code, Codex |
| Model billing | Your Claude plan | Your Claude or ChatGPT plan, or an Anthropic or OpenAI API key |
| Plans | [Pro, Max, Ultra, Team, and some Enterprise seats](https://code.claude.com/docs/en/claude-code-on-the-web). Pro is [$20 a month](https://claude.com/pricing) | Any Claude plan that Claude Code runs on, or an API key |
| Price of the tool | [No separate charge for the VM](https://code.claude.com/docs/en/claude-code-on-the-web) | Free app. Cloud sandbox time past $10 a month per workspace is billed |
| Start a task from | [Browser, Claude app on your phone, desktop app, `claude --cloud`](https://code.claude.com/docs/en/claude-code-on-the-web), scheduled routines | Mac app, web app, Slack, automations |
| Git host | [GitHub](https://code.claude.com/docs/en/claude-code-on-the-web#limitations) | GitHub |
| Fixes failing checks and review comments | Yes, with [Auto-fix](https://code.claude.com/docs/en/claude-code-on-the-web#auto-fix-pull-requests) | Yes. With Vespin's GitHub App, agents hear about failed checks and review comments as they happen |
| Source | Hosted service | Open source, Apache-2.0 |

## One agent or two

Claude Code on the web runs Claude Code only. Vespin runs Claude Code and Codex, each on the plan or key you connect, so you can start a Codex agent and a Claude Code agent on the same task or have one review the other's pull request. If you never use Codex, this difference doesn't matter to you.

## Where the work runs

Anthropic runs each session in its own VM and keeps your GitHub credentials out of it, routing Git through a [proxy](https://code.claude.com/docs/en/claude-code-on-the-web#github-authentication-options). A session that sits idle [loses its VM](https://code.claude.com/docs/en/claude-code-on-the-web#environment-expired). Reopening it brings the conversation back on a fresh machine, but not shell commands or subagents that were still running. `claude --teleport` pulls a session into your terminal.

Vespin runs each cloud agent in its own sandbox with its own checkout. A sandbox stops after 5 idle minutes, but its checkout lives on a drive that outlasts the stop, so the agent picks up where it left off. We delete it after 7 days unused. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or on a Linux server you add, where it can use things only that machine has, and you can move an agent from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Running many at once

Both run sessions in parallel. Each `claude --cloud` starts its own session, and Anthropic's [Projects](https://code.claude.com/docs/en/claude-projects), in public beta, have Claude start and track a thread for each piece of work in one conversation. Either way, every session draws on the same [plan limits](https://code.claude.com/docs/en/claude-code-on-the-web#limitations) as the rest of your Claude use.

In Vespin, a task holds its agents, sub-tasks, and pull requests. Agents can start other agents, and a Manager, a long-lived agent you hand work to, starts and follows agents for you. When an agent needs a decision or a review, it posts a thread to your inbox, so you answer the ones waiting on you instead of opening each session. You can add several Claude plans and keys, and a turn starts on the first one with room.

## Teams

On Team and Enterprise plans, Anthropic adds organization settings, and you can [share a session](https://code.claude.com/docs/en/share-sessions) by link. Vespin's workspace is shared by default. Teammates see each other's tasks and agents, can message an agent, and can fork one to carry on with their own plan. Memory keeps a team's settled facts for every later agent, and a Slack bot starts agents from a mention.

## When Claude Code on the web is the better choice

- You use only Claude Code and already pay for a Claude plan.
- You want to start and check sessions from the Claude app on your phone.
- You want Git credentials kept out of the VM by Anthropic's proxy.
- You want no extra account, token, or bill.

## When Vespin is the better choice

- You want Claude Code and Codex on the same work.
- You want to pay with an API key, or with several plans and keys in turn.
- Some agents need your own Mac or a Linux server.
- Your team wants one inbox, shared agents, and Slack and automation triggers across all of it.
