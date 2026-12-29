---
title: Vespin vs Cursor Cloud Agents
description: Cursor Cloud Agents (now Grok Build) run Cursor's own agent on its cloud VMs. Vespin runs Claude Code, Codex, and Antigravity on your own plans, with managers and a decision inbox.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Is Cursor now Grok Build?
    a: "Yes. [Cursor was renamed Grok Build](https://grok.com/news/cursor-is-now-grok-build) on November 30, 2026. Its docs still call the feature Cloud Agents, and the web app is still at cursor.com/agents."
  - q: Can Cursor Cloud Agents use my Claude or ChatGPT plan?
    a: "Its docs don't list that option. Claude and GPT models are [billed at API list price from prepaid credit](https://docs.grok.com/build/agents-window/models-and-pricing), and Teams and Enterprise pay a token rate on top for eligible models. Vespin runs Claude Code on your Claude plan and Codex on your ChatGPT plan."
  - q: Can both run agents on my own Mac?
    a: "Yes. With Cursor, [your Mac runs the tool calls and the agent loop stays in its cloud](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted/my-machines). With Vespin, [Claude Code or Codex runs on the Mac](/docs/machines). Either way, the Mac has to stay on."
  - q: Can I run Cursor's agent in Vespin?
    a: Yes. Vespin runs Grok Build agents in the cloud with an API key from a paid Grok Build plan. It can't use the plan's sign-in the way it does for Claude, ChatGPT, and Google AI plans.
---

Cursor Cloud Agents run Cursor's own agent on cloud VMs, billed through a Cursor plan. Vespin is an open-source, Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff bot that delegates work to Claude Code, Codex, and Antigravity on the plans you already pay for.

We build Vespin. Every Cursor fact below was checked against its docs on December 29, 2026. Cursor was renamed [Grok Build](https://grok.com/news/cursor-is-now-grok-build) in November, so most of those links point to grok.com; we still say Cursor here since most people do.

## Side by side

| | Cursor Cloud Agents | Vespin |
| --- | --- | --- |
| Agents | Cursor's own | Claude Code, Codex, Antigravity, Grok Build |
| Models | [Grok, Composer, Claude, GPT, Gemini, and more](https://docs.grok.com/build/agents-window/models-and-pricing) | Whatever each agent runs |
| Model billing | [Weekly pool for Grok and Composer; API list price for the rest](https://docs.grok.com/build/agents-window/models-and-pricing) | Your Claude, ChatGPT, or Google AI plan, or an API key |
| Price | [From $30 a month](https://grok.com/pricing) | Free for now, model not included |
| Cloud machine | [A VM per agent](https://docs.grok.com/build/agents-window/cloud-agent), Linux, with [macOS](https://docs.grok.com/build/agents-window/cloud-agent/macos) and [Windows](https://docs.grok.com/build/agents-window/cloud-agent/windows) in beta | A Linux sandbox per agent |
| Your own machine | [Runs the tools; the agent loop stays in Cursor's cloud](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted) | [Runs the agent itself](/docs/machines) |
| Start work from | [Desktop, web, iOS, Android, Slack, Linear, GitHub, Bitbucket, API](https://docs.grok.com/build/agents-window/cloud-agent) | Mac app, web, iOS beta, Slack, CLI |
| Code hosts | [GitHub, GitLab, Bitbucket Cloud, Azure DevOps](https://docs.grok.com/build/agents-window/cloud-agent) | GitHub |
| Source | Hosted service | [Apache-2.0](https://github.com/ReviewStage/vespin) |

## Whose agent you get

Cursor gives you many models, but one agent. Pick Claude Opus in a cloud agent and you get Cursor's agent calling Opus, not Claude Code.

Vespin runs the native Claude Code, Codex, and Antigravity harnesses directly. Claude Code and Codex can work on the same task, and one can review the other's pull request. The trade-off is that you need a plan or API key for each vendor you use.

## What you pay

Cloud agents start on Cursor's Premium plan at [$30 a month](https://grok.com/pricing). Free and Plus don't include them. Teams pay [$30, $100, or $200 per seat](https://docs.grok.com/build/agents-window/account/teams/pricing). Each paid plan has a weekly pool for Grok and Composer. Claude, GPT, and Gemini aren't in the pool, so you pay API list price for them from the first request.

Cursor's desktop app takes [your own API key](https://docs.grok.com/build/agents-window/help/models-and-usage/api-keys). Its cloud agents didn't, per an [August 2026 Cursor forum reply](https://forum.cursor.com/t/why-is-byok-not-available-on-cloud-agents/167358).

Vespin's hosted version is free for now. You [connect a Claude, ChatGPT, or Google AI plan, or paste an API key](/docs/install), and the vendor bills you for the model. If you already pay for Claude Max, your cloud agents use that. If you don't pay for any of them, Cursor's single bill is simpler.

## Keeping up with many agents

Cursor is no longer tied to its editor. You can run cloud agents from a browser, your phone, or Slack without opening it. [Projects](https://docs.grok.com/build/agents-window/agent/projects) give you a coordinator that plans work, starts agents, and keeps shared context for months. Teammates can join a Project, and each gets their own chat and coordinator.

Vespin splits orchestration between [managers](/docs/managers) and a decision [inbox](/docs/inbox). You message your Chief of Staff, which breaks the request into tasks and delegates them to long-lived managers (one for iOS, one for infra, and so on) that keep context across tasks. A Cursor Project is scoped to one body of work. A Vespin manager owns part of your codebase or team until you archive it.

When an agent is blocked or needs sign-off, it sends a decision, to-do, or question to your inbox. You reply there and it keeps going without you digging through transcripts.

## Running on your own machines

Both let you use a Mac or a Linux server. With Cursor, the checkout and local credentials stay on your machine, while planning and inference run in its cloud. The worker [sends up what the agent needs](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted#what-leaves-your-network), such as file contents and terminal output. Teams can also put machines in a shared [pool](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted/pool), which Vespin doesn't have.

With Vespin, the agent runs on your machine and talks to its model from there. Transcripts still sync to Vespin so you can steer from web or iOS. An Apple silicon Mac, or a Linux server with KVM, gives each agent its own VM. Other machines give each agent a folder with its own worktree. Grok Build agents don't run on Linux machines you add.

## When Cursor fits better

Cursor makes more sense if you want your editor and cloud agents in one app (Vespin isn't an editor), or if your repos live on GitLab, Bitbucket, or Azure DevOps (Vespin only opens pull requests on GitHub).

It also fits better if you need hosted macOS or Windows machines (both in beta), an Android app, or [domain allowlists](https://docs.grok.com/build/agents-window/cloud-agent/security-network). Vespin's cloud sandboxes are Linux with open internet access, so Xcode builds require your own Mac. And if you mostly run Grok or Composer, Cursor includes them in the plan, while Vespin requires an API key.

## When Vespin fits better

Vespin fits better if you already pay for Claude or ChatGPT and want cloud agents running on those plans, or if you want Claude Code and Codex working together on the same codebase. It's built for people running enough agents in parallel that an inbox and managers beat babysitting separate chats, and for teams that want Apache-2.0 source they can read or fork.

If you run one or two agents at a time and like Cursor, stay there.
