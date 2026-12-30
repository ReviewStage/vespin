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

An always-on coding agent starts work on its own and keeps going after you close your laptop. You can set one up three ways: run a prompt on a schedule, trigger an agent from an event, or keep a long-lived agent that owns an area and delegates the work.

## Schedule, event, or long-lived agent

Schedules fit work that's due whether or not anything happened, like Monday dependency updates or a nightly sweep of flaky tests. Most scheduled runs start fresh from a saved prompt, so the prompt needs to spell out what done looks like.

Events fit work with a clear trigger: a failing CI check, a labeled issue, a Sentry alert. The agent gets the event payload upfront, and you spend nothing on quiet days.

Long-lived agents make sense once you start repeating yourself. One owns an area like releases or the iOS app, remembers what you told it last week, and spins up coding agents to write the code. It takes more setup and burns more of your plan. If you just want one weekly job, stick to a schedule.

## Where it runs

An agent on your laptop stops when the laptop sleeps. Claude Code's [scheduling docs](https://code.claude.com/docs/en/scheduled-tasks#compare-scheduling-options) spell this out: cloud tasks run with your machine off, desktop tasks need it awake, and `/loop` needs the session open.

You can also run on a server that stays up. Start a CLI agent from `cron`, or run [OpenClaw](https://docs.openclaw.ai/automation/cron-jobs), which is open source and has a scheduler and webhooks built in. Its [Gateway has to be running](https://docs.openclaw.ai/automation/cron-jobs/how-it-works) for a job to fire. Your code and credentials never leave your machine, and you own the upkeep.

## What each vendor offers

| Tool | What starts a run | Long-lived agent | Worth knowing |
| --- | --- | --- | --- |
| [Claude Code](https://code.claude.com/docs/en/routines) | A schedule, an API call, or a GitHub event | [Projects](https://code.claude.com/docs/en/claude-projects), in public beta | Cloud scheduled tasks are in research preview and run at most once an hour |
| [ChatGPT and Codex](https://learn.chatgpt.com/docs/automations) | A schedule, or a Gmail, Slack, or GitHub event | [Dots](https://learn.chatgpt.com/docs/dots) | Event triggers work on the web and mobile, not in the desktop app or Codex CLI |
| [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automations) | A schedule, an issue or pull request event, or an API call | None listed; automations in a group share storage | Private and internal repositories only |
| [Grok Build](https://docs.grok.com/build/agents-window/cloud-agent/automations) | A schedule, a webhook, or an event from GitHub, GitLab, Slack, Linear, Sentry, or PagerDuty | [Projects](https://docs.grok.com/build/agents-window/agent/projects) | Needs a plan with cloud agents: Premium or higher, Teams, or Enterprise |
| [Devin](https://docs.devin.ai/product-guides/automations) | A schedule, a webhook, or an event from GitHub, GitLab, Slack, Teams, Linear, Jira, and others | [Bots](https://docs.devin.ai/work-with-devin/bots) | GitHub automations fire only on private repositories until an admin changes it |
| [Warp](https://docs.warp.dev/platform/integrations/) | A cron schedule, Slack, Linear, Jira, GitHub, or an API call | None listed | Each [scheduled run](https://docs.warp.dev/platform/triggers/scheduled-agents/) is a fresh session |
| [Antigravity](https://antigravity.google/docs/remote-agents) | A schedule | None listed | Cloud automations need Google AI Pro or Ultra, or an eligible work plan |
| [Vespin](https://vespin.dev/docs/automations) | A schedule, a webhook, or an event from GitHub, Slack, Linear, or Sentry | [managers](https://vespin.dev/docs/managers) | No GitLab or Jira triggers |

We read each vendor's docs on December 29, 2026. Several of these features are still in preview, so check the linked page before you build on one.

## The long-lived agents

The basic loop is the same across all of them: you talk to one agent, it spins up others, and it pings you when it needs a decision. Where they differ is who can share them and which coding agents they can run.

Claude Code's Projects only run Claude, and a project [belongs to one user](https://code.claude.com/docs/en/claude-projects#limitations), so you can't share it with a teammate.

Dots aren't only for code. A dot has its own cloud computer, answers in ChatGPT or Slack, and [decides when to wake up](https://learn.chatgpt.com/docs/dots) and continue. For code, it can use a Codex cloud environment you've set up. You need [an eligible ChatGPT plan](https://learn.chatgpt.com/docs/dots#access), such as Pro or Business Premium.

Grok Build's Projects can watch a Slack channel, a schedule, or your pull requests. On a team account, [each teammate gets their own coordinator](https://docs.grok.com/build/agents-window/agent/projects), and everyone shares the task board and context.

Devin's Bots start Devin sessions and collect decisions and reviews in one list. You can [share a Bot](https://docs.devin.ai/work-with-devin/bots/access-and-security), but everyone you add can use every sign-in and secret it holds.

## Before you leave one running

Keep the job narrow. "Fix the failing check on this pull request" is easy to review; "improve test coverage" isn't. Spell out what to produce, when to stop, and what to do when there's nothing to fix.

Treat event text as untrusted. Anyone who can open an issue can put prompt instructions in it. Copilot [ignores events from people without write access](https://docs.github.com/en/copilot/concepts/agent-capabilities/agent-powered-workflows-and-operations/about-automations) by default. Whatever tool you pick, scope the agent to only the repositories and tools the job needs.

Only get pinged when it matters. If an agent reports every quiet run, you'll tune it out. Have it message you only when something changed or it needs a decision, then review the first ten runs yourself and tighten the prompt.

## How Vespin does it

We build [Vespin](https://vespin.dev), an open-source Slack-style workspace and decision inbox (macOS, web, iOS) for coding agents. It runs Claude Code, Codex, Antigravity, and Grok Build on your own subscriptions or API keys under Apache-2.0.

Long-lived agents in Vespin are called [managers](https://vespin.dev/docs/managers). Each one owns an area, has its own chat and memories, creates tasks, and delegates them to coding agents while handling their questions. You also get a private Chief of Staff that routes your requests to the right manager. You can keep a manager private, share it with a few teammates, or open it to the whole workspace.

[Automations](https://vespin.dev/docs/automations) trigger runs on a schedule (as often as every minute) or from GitHub, Slack, Linear, Sentry, or a webhook. Each run either starts a fresh agent or messages a manager. A failed run retries once; three failures in a row pause the automation.

When an agent needs a call from you, it lands in your [Inbox](https://vespin.dev/docs/inbox) as a decision, to-do, or question. You answer there and the agent keeps going.

The trade-offs are straightforward. A manager runs on its owner's subscription or API key, so a busy one burns through that quota faster. We don't have GitLab or Jira triggers yet. And we don't sell model usage, so you bring your own accounts.

## Which one to pick

If you use one vendor's agent and want one job done every night, use that vendor's scheduled tasks. You already have the account. If your code is in private GitHub repositories and you pay for Copilot, its automations are already there. If you need GitLab triggers, use Grok Build or Devin.

Use Vespin if you want Claude Code and Codex under the same long-lived agent, or if your team needs to see and answer the same agents. If the code can't leave your own machine, run a CLI agent on a server you control.
