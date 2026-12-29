---
title: "Always-on coding agents: what they are and how to run them"
description: Three ways to keep a coding agent working after you close your laptop, and what each vendor offers.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Does an always-on agent run every minute of the day?
    a: Usually not. Most sleep until a schedule, an event, or a message starts a turn, then stop when the turn ends. In Vespin, a manager only acts when a message, an automation, or a wakeup it set starts its turn.
  - q: Can I keep a coding agent running on my laptop?
    a: Only while the laptop is awake. Claude Code's [desktop scheduled tasks](https://code.claude.com/docs/en/scheduled-tasks#compare-scheduling-options) and [project tasks in the ChatGPT desktop app](https://learn.chatgpt.com/docs/automations) both need the machine on. For work that has to run overnight, use a cloud agent or a server that stays up.
  - q: What does an always-on agent cost?
    a: Mostly the model, and every run uses some, including the runs that find nothing to do. Claude's scheduled tasks [draw on your subscription's usage](https://code.claude.com/docs/en/routines#usage-and-limits), and a Copilot automation uses [AI credits and GitHub Actions minutes](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automations). Vespin is free to use for now, and its agents run on your own plan or API key.
  - q: Should an always-on agent merge its own pull requests?
    a: Not at first. Protect your default branch on GitHub so a person has to approve. Loosen it once you've read enough of that agent's pull requests to trust it.
---

An always-on coding agent starts work without you and keeps going after you close your laptop. There are three ways to get one: run a prompt on a schedule, start an agent when something happens, or keep one long-lived agent that owns an area and hands out the work.

## Schedule, event, or long-lived agent

Use a schedule for work that's due whether or not anything happened, like dependency updates on Monday or a nightly look at flaky tests. Most scheduled runs start fresh from a saved prompt, so the prompt has to say what done looks like.

Use an event when the work has a clear cause: a check fails, an issue gets a label, an error alert fires. The agent starts with that event in hand, and you spend nothing on quiet days.

Use a long-lived agent when you'd otherwise repeat yourself. It owns something like releases or the iOS app, remembers what you told it last week, and starts other agents to write the code. It takes more setup and uses more of your plan. For one weekly job, a schedule is enough.

## Where it runs

An agent on your laptop stops when the laptop sleeps. Claude Code's [own comparison](https://code.claude.com/docs/en/scheduled-tasks#compare-scheduling-options) spells this out: cloud tasks run with your machine off, desktop tasks need it on, and `/loop` needs the session open too.

You can also use a server that stays up. Start a CLI agent from `cron`, or run [OpenClaw](https://docs.openclaw.ai/automation/cron-jobs), which is open source and has a scheduler and webhooks built in. Its [Gateway has to be running](https://docs.openclaw.ai/automation/cron-jobs/how-it-works) for a job to fire. The code and credentials stay on your machine, and so does the upkeep.

## What each vendor offers

| Tool | What starts a run | Long-lived agent | Worth knowing |
| --- | --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/en/routines) | A schedule, an API call, or a GitHub event | [Projects](https://code.claude.com/docs/en/claude-projects), in public beta | Cloud scheduled tasks are in research preview and run at most once an hour |
| [ChatGPT and Codex](https://learn.chatgpt.com/docs/automations) | A schedule, or a Gmail, Slack, or GitHub event | [Dots](https://learn.chatgpt.com/docs/dots) | Event triggers work on the web and mobile, not in the desktop app or Codex CLI |
| [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automations) | A schedule, an issue or pull request event, or an API call | None listed; automations in a group share storage | Private and internal repositories only |
| [Grok Build](https://docs.grok.com/build/agents-window/cloud-agent/automations) | A schedule, a webhook, or an event from GitHub, GitLab, Slack, Linear, Sentry, or PagerDuty | [Projects](https://docs.grok.com/build/agents-window/agent/projects) | Needs a plan with cloud agents: Premium or higher, Teams, or Enterprise |
| [Devin](https://docs.devin.ai/product-guides/automations) | A schedule, a webhook, or an event from GitHub, GitLab, Slack, Teams, Linear, Jira, and others | [Bots](https://docs.devin.ai/work-with-devin/bots) | GitHub automations fire only on private repositories until an admin changes it |
| [Warp](https://docs.warp.dev/platform/integrations/) | A cron schedule, Slack, Linear, Jira, GitHub, or an API call | None listed on the pages we read | Each [scheduled run](https://docs.warp.dev/platform/triggers/scheduled-agents/) is a fresh session |
| [Antigravity](https://antigravity.google/docs/remote-agents) | A schedule | None listed on the page we read | Cloud automations need Google AI Pro or Ultra, or an eligible work plan |
| [Vespin](https://vespin.dev/docs/automations) | A schedule, a webhook, or an event from GitHub, Slack, Linear, or Sentry | [managers](https://vespin.dev/docs/managers) | No GitLab or Jira triggers |

We read each vendor's docs on December 29, 2026. Some of these features are previews, so check the linked page before you build on one.

## The long-lived agents

These work alike. You talk to one agent, it starts others, and it tells you when it needs you. They differ in who can use them and which agents they start.

Claude Code's Projects run Claude only, and a project [belongs to one user](https://code.claude.com/docs/en/claude-projects#limitations). You can't share it with a teammate.

Dots aren't only for code. A dot has its own cloud computer, answers in ChatGPT or Slack, and [decides when to wake up](https://learn.chatgpt.com/docs/dots) and continue. For code, it can use a Codex cloud environment you've set up. You need [an eligible ChatGPT plan](https://learn.chatgpt.com/docs/dots#access), such as Pro or Business Premium.

Grok Build's Projects can watch a Slack channel, a schedule, or your pull requests. On a team account, [each teammate gets their own coordinator](https://docs.grok.com/build/agents-window/agent/projects), and everyone shares the task board and context.

Devin's Bots start Devin sessions and collect decisions and reviews in one list. You can [share a Bot](https://docs.devin.ai/work-with-devin/bots/access-and-security), but everyone you add can use every sign-in and secret it holds.

## Before you leave one running

Give it one narrow job. "Fix the failing check on this pull request" is easier to judge than "improve test coverage." Say what to produce, when to stop, and what to do when there's nothing to do.

Treat event text as untrusted. Anyone who can open an issue can put instructions in it. Copilot [ignores events from people without write access](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automations) by default. Whatever you use, give the agent only the repositories and tools the job needs.

Tell it when to message you. If it reports every run, you'll stop reading. Ask to hear from it only when something changed or you have to decide. Then read the first ten runs yourself and fix the prompt.

## How Vespin does it

We build [Vespin](https://vespin.dev), a Slack-style workspace and decision inbox for coding agents. It runs Claude Code, Codex, Antigravity, and Grok Build on your own plans or API keys. It's open source under Apache-2.0.

The long-lived agents are called [managers](https://vespin.dev/docs/managers). Each one owns an area, has its own chat, and keeps its own memories. It creates tasks, starts coding agents on them, and their questions go through it. You also get a private one, your Chief of Staff, which hands your work to the others. You can open a manager to the whole workspace, a few people, or only you.

[Automations](https://vespin.dev/docs/automations) start agents on a schedule, as often as every minute, or from the events in the table. Each run goes to a new agent or to one manager as a message. A failed run is retried once, and after three failed runs in a row the automation turns off.

When something needs you, it lands in your [Inbox](https://vespin.dev/docs/inbox) as a decision, a to-do, or a question. You answer there and the agent continues.

The trade-offs: a manager runs on its owner's plan, so a busy one uses that plan up faster. There are no GitLab or Jira triggers. And you need your own Claude, ChatGPT, or other model account, because we don't sell usage.

## Which one to pick

If you use one vendor's agent and want one job done every night, use that vendor's scheduled tasks. You already have the account. If your code is in private GitHub repositories and you pay for Copilot, its automations are already there. If you need GitLab triggers, use Grok Build or Devin.

Use Vespin if you want Claude Code and Codex under the same long-lived agent, or if your team needs to see and answer the same agents. If you want the machine to be yours, run a CLI agent on your own server.
