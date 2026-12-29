---
title: Vespin vs Cursor Cloud Agents
description: Cursor Cloud Agents, now part of Grok Build, run Cursor's agent in its cloud. Vespin runs Claude Code, Codex, and Antigravity on your own plans. Here's how they compare.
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

Cursor Cloud Agents run Cursor's own agent on cloud VMs, billed through your Cursor plan. Vespin is a Slack-style workspace and decision inbox that runs Claude Code, Codex, and Antigravity on the plans you already pay for. Pick Cursor if you want an editor and cloud agents from one vendor. Pick Vespin if you want agents from several vendors in one place, with managers that hand out the work.

We build Vespin. We checked the Cursor facts below against its own pages on December 29, 2026. Cursor became [Grok Build](https://grok.com/news/cursor-is-now-grok-build) in November, so most of those pages now live on grok.com. We say Cursor here because that's what most people still call it.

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

Cursor gives you many models but one agent. Pick Claude Opus in a cloud agent and you get Cursor's agent calling Opus, not Claude Code.

Vespin runs the vendors' agents themselves. A Claude Code agent and a Codex agent can work on the same task, and one can review the other's pull request. The catch is that you need a plan or key for each vendor you use.

## What you pay

Cloud agents start on Cursor's Premium plan at [$30 a month](https://grok.com/pricing). Free and Plus don't include them. Teams pay [$30, $100, or $200 per seat](https://docs.grok.com/build/agents-window/account/teams/pricing). Each paid plan has a weekly pool for Grok and Composer. Claude, GPT, and Gemini aren't in the pool, so you pay API list price for them from the first request.

Cursor's desktop app takes [your own API key](https://docs.grok.com/build/agents-window/help/models-and-usage/api-keys). Its cloud agents didn't when [Cursor answered the question on its forum](https://forum.cursor.com/t/why-is-byok-not-available-on-cloud-agents/167358) in August 2026.

Vespin's hosted version is free for now. You [connect a Claude, ChatGPT, or Google AI plan, or paste an API key](/docs/install), and the vendor bills you for the model. If you already pay for Claude Max, your cloud agents use that. If you don't pay for any of them, Cursor's single bill is simpler.

## Keeping up with many agents

Cursor is no longer tied to its editor. You can run cloud agents from a browser, your phone, or Slack without opening it. [Projects](https://docs.grok.com/build/agents-window/agent/projects) give you a coordinator that plans work, starts agents, and keeps shared context for months. Teammates can join a Project, and each gets their own chat and coordinator.

Vespin is built around two things: managers and an inbox. Your Chief of Staff takes a request, splits it into tasks, and starts agents on them. [Managers](/docs/managers) are long-lived agents that each own an area, such as iOS or infra, and remember it between tasks. A Project is scoped to a body of work. A manager is scoped to a part of your codebase or team, and stays until you archive it.

When an agent needs you, it posts a decision, a to-do, or a question to your [inbox](/docs/inbox). You answer there and the agent continues. You don't have to open its transcript to find out what it wants.

## Running on your own machines

Both let you use a Mac or a Linux server. With Cursor, the checkout and local credentials stay on your machine, while planning and inference run in its cloud. The worker [sends up what the agent needs](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted#what-leaves-your-network), such as file contents and terminal output. Teams can also put machines in a shared [pool](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted/pool), which Vespin doesn't have.

With Vespin, the agent runs on your machine and talks to its model from there. The conversation still syncs to Vespin so you can read it elsewhere. An Apple silicon Mac, or a Linux server with KVM, gives each agent its own VM. Other machines give each agent a folder with its own worktree. Grok Build agents don't run on Linux machines you add.

## When Cursor fits better

Use Cursor if you want to write code in the same app that runs your agents. Vespin isn't an editor.

Use it if your code is on GitLab, Bitbucket, or Azure DevOps. Vespin's agents open pull requests on GitHub only.

Use it if you need hosted macOS or Windows machines (both in beta), an Android app, or [domain allowlists for agents](https://docs.grok.com/build/agents-window/cloud-agent/security-network). Vespin's cloud sandboxes run Linux with open internet access. For Xcode, you'd add your own Mac.

Use it if you mostly run Grok or Composer. They're included in the plan, and in Vespin you'd pay for them with an API key.

## When Vespin fits better

Use Vespin if you already pay for Claude or ChatGPT and want cloud agents on that plan. Use it if you want Claude Code and Codex on the same work, or if you're running enough agents that you'd rather answer an inbox than check chats. And use it if you want the code to be open source.

If you run one or two agents at a time and like Cursor, stay there. You don't need another app for that.
