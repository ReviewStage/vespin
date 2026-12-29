---
title: T3 Code alternatives that run coding agents in the cloud
description: AQ, Capy, Cloudroom, Conductor, and Vespin run coding agents on hosted machines. What each one runs and costs, and when T3 Code is still the better fit.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Does T3 Code have a hosted cloud?
    a: No. [Its FAQ](https://github.com/pingdotgg/t3code/blob/main/docs/user/faq.md) says agents run wherever the T3 Code server runs, whether that's a desktop, a server, or a VPS. T3 Connect only links your devices to that machine; it doesn't run agents.
  - q: Can T3 Code keep working with my laptop closed?
    a: Yes, if the agents run on a machine that stays on. Install T3 Code on a server or spare computer, run `t3 up` there, and connect from your laptop or phone. If they run on the laptop itself, they stop when it sleeps.
  - q: Which of these can I try in the cloud for free?
    a: Vespin's hosted version is free for now. Cloudroom's Free plan gives you 1,000 one-time Cloud Credits (about 10 hours of agent work, by Cloudroom's estimate). AQ's Free plan includes a cloud machine for 7 days or 10 hours, whichever comes first. Capy's Free plan is local-only, with the first week of Lite for $1. Conductor Cloud requires a Pro, Team, or Enterprise plan.
  - q: Can I use my Claude or ChatGPT plan?
    a: Yes, in T3 Code and all five cloud tools. Usage counts against your plan's limits. AQ, Capy, and Cloudroom meter cloud machine time separately.
  - q: Which of these are open source?
    a: T3 Code and Orkas are MIT. Cloudroom and Vespin are Apache-2.0. AQ, Capy, and Conductor don't publish an open-source license.
---

T3 Code runs coding agents on your own machines. AQ, Capy, Cloudroom, Conductor, and Vespin run them on hosted machines, so they keep working after you close your laptop. Orkas often comes up in the same searches, so it's included below, though it runs locally too.

We build Vespin, so take our opinion with that in mind. Everything below is in alphabetical order and pulled from each tool's site, docs, or repo. If you already have a machine that stays on, you probably don't need to switch.

## What T3 Code does

[T3 Code](https://github.com/pingdotgg/t3code) is a free, MIT-licensed app for the coding agents already installed on your machine: Claude Code, Codex, OpenCode, Grok Build, Antigravity, GitHub Copilot, and others. It ships desktop apps for macOS, Windows, and Linux, plus iOS and Android apps.

It's local-first, but it doesn't have to run on your laptop. You can run the server on any machine you own and connect over your local network, Tailscale, SSH, or T3 Connect (free for up to 3 host machines). The catch is that [the host has to stay awake](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md), and keeping it running is on you.

## When to stay with T3 Code

Stay with T3 Code if any of these apply. It's a better fit than the cloud tools below, ours included:

- You already have a server, VPS, or spare computer that stays on. Run `t3 up` on it and close your laptop.
- You want native apps on both iOS and Android.
- Your repos live on GitLab, Bitbucket, Azure DevOps, Forgejo, or Gitea. T3 Code [supports all of them](https://github.com/pingdotgg/t3code/blob/main/docs/user/source-control.md). Capy, Conductor Cloud, and Vespin only open pull requests on GitHub.
- You want your code and prompts to go [straight from your machine to the model provider](https://github.com/pingdotgg/t3code/blob/main/docs/user/faq.md).

Switch to a hosted tool if you don't want to babysit a server, want a fresh sandbox per agent, or want your team working with the same agents.

## The cloud tools side by side

| Tool | Cloud agents | Cloud price | Runs on your machines too | License |
| --- | --- | --- | --- | --- |
| [AQ](https://aq.dev) | Claude Code, Codex, OpenCode, Devin, more | 7-day or 10-hour trial; from $20/mo per company | Mac; servers on Enterprise | None published |
| [Capy](https://capy.ai) | Capy's agent, on models from many providers | $20/mo per organization, first week $1; or prepaid credits | Mac, Windows, Linux | None published |
| [Cloudroom](https://www.cloudroom.dev) | Claude Code, Codex, Pi, OpenCode, more | 1,000 one-time credits; from $50/mo | Mac, Windows, Linux | Apache-2.0 |
| [Conductor](https://www.conductor.build) | Claude Code, Codex, OpenCode, Antigravity, more | Not published; needs Pro, Team, or Enterprise | Mac | None published |
| [Vespin](https://vespin.dev) | Claude Code, Codex, Antigravity, Grok Build | Free | Apple silicon Mac, Linux | Apache-2.0 |

Checked December 29, 2026. Prices are monthly, before tax. Model usage is billed separately unless noted.

## AQ

[AQ](https://aq.dev) is built for multiplayer work. Teammates can open the same thread, watch the agent run, and comment on a live preview of the app. Each task gets its own cloud machine, which [sleeps after 5 minutes of idle time](https://aq.dev/docs/cloud-machines/) and wakes on the next message.

[Pricing is per company, not per seat](https://aq.dev/pricing/). Lite is $20/mo for 75 cloud hours, Pro is $100/mo for 350, and Scale is $200/mo for 700, measured on a 4-CPU, 16 GB machine. Agents running on your own Mac don't count against those hours.

The iPhone app is in beta, and there is no Android app.

## Capy

[Capy](https://capy.ai) runs its own agent, and you pick the model behind it. For larger tasks, a long-lived Captain agent breaks up the work and delegates it to other agents. Once an agent opens a pull request, it also [fixes failing checks, responds to review comments, and resolves merge conflicts](https://docs.capy.ai/pull-requests).

[One plan covers your whole organization](https://capy.ai/pricing): Lite is $20/mo, Pro is $100/mo, and Max is $200/mo. Each plan bundles machine time, code reviews, and model usage. You can [bring your own Claude, ChatGPT, GitHub Copilot, or SuperGrok subscription](https://docs.capy.ai/models-and-pricing#subscriptions), though cloud machine time still costs extra. Pro and Max also support testing on cloud iPhones and Android phones, billed hourly.

Capy works with [GitHub.com only](https://docs.capy.ai/integrations/github), not GitHub Enterprise Server.

## Cloudroom

[Cloudroom](https://github.com/davidondrej/cloudroom) is the closest thing to T3 Code with a hosted cloud attached. It's an Apache-2.0 desktop app for macOS, Windows, and Linux that runs Claude Code, Codex, and other agents on your own accounts. You can hand off a live session between your computer and the cloud, or self-host the cloud runner on Ubuntu 24.04.

[Local agents are free](https://www.cloudroom.dev/pricing). The Free plan includes 1,000 one-time Cloud Credits and up to 5 concurrent agents. Pro is $50/mo for 55,000 monthly credits and up to 50 concurrent agents. Cloudroom estimates roughly 100 credits per hour of agent work, more for heavy builds and test suites.

## Conductor

[Conductor](https://www.conductor.build) is a Mac app with a companion [iPhone app](https://apps.apple.com/us/app/conductor-build/id6791228564). Agents run either in local workspaces or in [Conductor Cloud](https://www.conductor.build/docs/cloud), where they keep running with your laptop closed and teammates can share a workspace.

The local app is [free](https://www.conductor.build/docs/reference/harnesses). [Conductor Cloud requires a Pro, Team, or Enterprise plan](https://www.conductor.build/docs/cloud/faq), and Team is invite-only. Plan prices aren't listed on the site. Cloud compute is currently included at no extra charge, though Conductor says it plans to bill for it later.

Conductor is [part of Meta](https://www.conductor.build/announcement). It previously announced a shutdown of Conductor Cloud, then [reversed course](https://www.conductor.build/changelog/0.94.2-conductor-is-back) in November 2026.

## Vespin

[Vespin](https://github.com/ReviewStage/vespin) is what we build. It's a Slack-style workspace where a chief of staff and manager agents delegate your work to coding agents, and anything that needs a decision lands in your inbox. Each cloud agent runs in its own sandbox and opens its own pull request.

Vespin runs Claude Code, Codex, and Antigravity on your own subscriptions or API keys, and Grok Build on an API key. The hosted version is free for now, and you can also [run agents on your own Mac or Linux server](https://vespin.dev/docs/machines). Apache-2.0.

We don't have a desktop app for Windows or Linux or a native Android app, so you use the web app there. We also don't run OpenCode or GitHub Copilot, which T3 Code supports. If you prefer driving every agent directly, having a chief of staff and manager layer in the middle will just get in your way.

## Orkas runs on your computer

[Orkas](https://github.com/Orkas-AI/Orkas) is an MIT-licensed desktop app for macOS and Windows. It [runs Claude Code, Codex, and OpenCode locally](https://github.com/Orkas-AI/Orkas#readme) alongside its own agents for research, slides, and video. When your computer sleeps, the agents stop.

[Paid plans](https://orkas.ai/pricing/) start at $5.99/mo and add model credits, sync, and cloud storage, but not cloud machines for running agents.

## Which one to pick

- You have a machine that stays on: T3 Code.
- You want an open-source desktop app with a hosted cloud: Cloudroom.
- Your team wants to collaborate in the same agent session: AQ, or Conductor if everyone is on a Mac.
- You want models and cloud machines on one bill: Capy.
- You want to hand off work and only step in for decisions: Vespin.

If you only use Claude Code or only use Codex, start with [Claude Code on the web](run-claude-code-in-the-cloud.md#claude-code-on-the-web) or [Codex cloud](run-codex-in-the-cloud.md#codex-cloud-from-chatgpt). Both come with the paid plan you probably already have. For more local apps, see [the guide to running agents in parallel](run-coding-agents-in-parallel.md).
