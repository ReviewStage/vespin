---
title: T3 Code alternatives that run coding agents in the cloud
description: AQ, Capy, Cloudroom, Conductor, and Vespin run coding agents on hosted machines. What each one runs and costs, and when T3 Code is still the better fit.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Does T3 Code have a hosted cloud?
    a: No. [Its FAQ](https://github.com/pingdotgg/t3code/blob/main/docs/user/faq.md) says agents run wherever the T3 Code server runs, which can be a desktop, a server, or a VPS. T3 Connect links your devices to that machine and doesn't run agents.
  - q: Can T3 Code keep working with my laptop closed?
    a: Yes, if the agents run on another machine that stays on. Install T3 Code on a server or a spare computer, run `t3 up` there, and connect from your laptop or phone. If the agents run on the laptop itself, they stop when it sleeps.
  - q: Which of these can I try in the cloud for free?
    a: Vespin's hosted version is free for now. Cloudroom's Free plan has 1,000 one-time Cloud Credits, which it estimates at 10 hours of agent work. AQ's Free plan has a cloud machine for 7 days or 10 hours, whichever comes first. Capy's Free plan covers your own computers, and its first week of Lite costs $1. Conductor Cloud needs a Pro, Team, or Enterprise plan.
  - q: Can I use my Claude or ChatGPT plan?
    a: Yes, in T3 Code and in all five cloud tools. Usage counts against that plan's limits. In AQ, Capy, and Cloudroom, cloud machine time is metered separately.
  - q: Which of these are open source?
    a: T3 Code and Orkas are MIT. Cloudroom and Vespin are Apache-2.0. We found no open-source license for AQ, Capy, or Conductor.
---

T3 Code runs agents on your machines. AQ, Capy, Cloudroom, Conductor, and Vespin can run them on hosted ones, so they keep going when your laptop is closed. Orkas comes up in the same searches, but it runs agents on your own computer.

We build Vespin, so we have a stake in this. The tools are in alphabetical order, and the facts come from each one's own site, docs, or repo. If you have a machine that stays on, you may not need to switch.

## What T3 Code does

[T3 Code](https://github.com/pingdotgg/t3code) is a free app for the coding agents already installed on your machines: Claude Code, Codex, OpenCode, Grok Build, Antigravity, GitHub Copilot, and others. It has desktop apps for macOS, Windows, and Linux, and phone apps for iOS and Android. MIT license.

It's local-first, but it doesn't have to run on your laptop. Put the server on any machine you own and connect over your local network, Tailscale, SSH, or T3 Connect, which is free for up to 3 host machines. The catch is that [the host has to stay awake](https://github.com/pingdotgg/t3code/blob/main/docs/user/remote-access.md), and looking after it is your job.

## When to stay with T3 Code

Stay with T3 Code if any of these is true. It's a better fit than the cloud tools here, ours included.

- You have a server, a VPS, or a spare computer that stays on. Run `t3 up` on it and close your laptop.
- You want native phone apps on both iOS and Android.
- Your code is on GitLab, Bitbucket, Azure DevOps, Forgejo, or Gitea. T3 Code [works with all of them](https://github.com/pingdotgg/t3code/blob/main/docs/user/source-control.md). Capy, Conductor Cloud, and Vespin open pull requests on GitHub only.
- You want your code and prompts to go [straight from your machine to the model provider](https://github.com/pingdotgg/t3code/blob/main/docs/user/faq.md).

Move to a hosted tool if you don't want to run a server, if you want a separate machine for each agent, or if your team needs to work with the same agents.

## The cloud tools side by side

| Tool | Cloud agents | Cloud price | Runs on your machines too | License |
| --- | --- | --- | --- | --- |
| [AQ](https://aq.dev) | Claude Code, Codex, OpenCode, Devin, more | 7-day or 10-hour trial; from $20/mo per company | Mac; servers on Enterprise | None published |
| [Capy](https://capy.ai) | Capy's agent, on models from many providers | $20/mo per organization, first week $1; or prepaid credits | Mac, Windows, Linux | None published |
| [Cloudroom](https://www.cloudroom.dev) | Claude Code, Codex, Pi, OpenCode, more | 1,000 one-time credits; from $50/mo | Mac, Windows, Linux | Apache-2.0 |
| [Conductor](https://www.conductor.build) | Claude Code, Codex, OpenCode, Antigravity, more | Not published; needs Pro, Team, or Enterprise | Mac | None published |
| [Vespin](https://vespin.dev) | Claude Code, Codex, Antigravity, Grok Build | Free | Apple silicon Mac, Linux | Apache-2.0 |

We checked every tool on December 29, 2026. Prices are month to month, before tax. Model usage is extra unless the plan includes it.

## AQ

[AQ](https://aq.dev) is built for teams. Everyone can open the same thread, watch the agent work, and comment on a live preview of the app. Each task can get its own cloud machine, which [sleeps 5 minutes after its last use](https://aq.dev/docs/cloud-machines/) and wakes on the next message.

[You pay per company, not per person](https://aq.dev/pricing/). Lite is $20 a month with 75 cloud hours, Pro is $100 with 350, and Scale is $200 with 700. That's hours on a machine with 4 CPUs and 16 GB of memory. Agents on your own Mac don't use any.

The iPhone app is in beta, and we found no Android app.

## Capy

[Capy](https://capy.ai) has one agent, and you choose the model behind it. For bigger jobs, a long-lived agent called a Captain splits the work and hands it to others. The agent that opens a pull request also [fixes failing checks, answers review comments, and resolves conflicts](https://docs.capy.ai/pull-requests).

[One plan covers your whole organization](https://capy.ai/pricing). Lite is $20 a month, Pro is $100, and Max is $200, and each includes machine time, code reviews, and model usage. You can [connect a Claude, ChatGPT, GitHub Copilot, or SuperGrok plan](https://docs.capy.ai/models-and-pricing#subscriptions), but you still pay for machine time in the cloud. Pro and Max can also test on cloud iPhones and Android phones, billed by the hour.

It works with [GitHub.com only](https://docs.capy.ai/integrations/github), not GitHub Enterprise Server.

## Cloudroom

[Cloudroom](https://github.com/davidondrej/cloudroom) is the closest to T3 Code plus a cloud. It's an open-source desktop app for macOS, Windows, and Linux that runs Claude Code, Codex, and other agents on your own accounts. You can move a running session between your computer and the cloud. You can also host the cloud part yourself on Ubuntu 24.04.

[Local agents are free](https://www.cloudroom.dev/pricing). The Free plan has 1,000 one-time Cloud Credits and runs 5 agents at once. Pro is $50 a month for 55,000 credits a month and 50 agents at once. Cloudroom says an hour of agent work uses about 100 credits, more for heavy builds and tests.

## Conductor

[Conductor](https://www.conductor.build) is a Mac app. Agents run in local workspaces or in [Conductor Cloud](https://www.conductor.build/docs/cloud), where they keep working after you close your laptop and teammates can open the same workspace. There's an [iPhone app](https://apps.apple.com/us/app/conductor-build/id6791228564) too.

The local app is [free](https://www.conductor.build/docs/reference/harnesses). [Cloud needs a Pro, Team, or Enterprise plan](https://www.conductor.build/docs/cloud/faq), and Team is invite-only. We couldn't find plan prices on its site. Cloud compute has no extra charge right now, but Conductor says it plans to add one.

Conductor is [part of Meta](https://www.conductor.build/announcement). It had said Conductor Cloud would shut down, then [dropped that plan](https://www.conductor.build/changelog/0.94.2-conductor-is-back) in November 2026.

## Vespin

[Vespin](https://github.com/ReviewStage/vespin) is ours. It's a Slack-style workspace where a Chief of Staff agent hands your work to other agents, and anything that needs you goes to an inbox. Each cloud agent gets its own sandbox and opens its own pull request.

It runs Claude Code, Codex, and Antigravity on your own plans or API keys, and Grok Build on an API key. The hosted version is free for now. You can also [run agents on your own Mac or Linux server](https://vespin.dev/docs/machines). Apache-2.0.

There's no desktop app for Windows or Linux and no Android app, so you'd use the web app there. We don't run OpenCode or GitHub Copilot. T3 Code does. And if you like driving each agent yourself, a Chief of Staff is one more layer you don't need.

## Orkas runs on your computer

[Orkas](https://github.com/Orkas-AI/Orkas) is an MIT-licensed desktop app for macOS and Windows. It [runs Claude Code, Codex, and OpenCode on your computer](https://github.com/Orkas-AI/Orkas#readme) next to its own agents for research, slides, and video. When your computer sleeps, so do they.

[Paid plans](https://orkas.ai/pricing/) start at $5.99 a month and add model credits, sync, and cloud storage. They don't add cloud machines for your agents.

## Which one to pick

- You have a machine that stays on: T3 Code.
- You want an open-source desktop app with a hosted cloud: Cloudroom.
- Your team wants to work in the same agent session: AQ, or Conductor if everyone is on a Mac.
- You want models and machines on one bill: Capy.
- You want to hand off work and only hear about decisions: Vespin.

If you only use Claude Code or only use Codex, try [Claude Code on the web](run-claude-code-in-the-cloud.md#claude-code-on-the-web) or [Codex cloud](run-codex-in-the-cloud.md#codex-cloud-from-chatgpt) first. They come with the paid plan you may already have. For more local apps, see [the guide to running agents in parallel](run-coding-agents-in-parallel.md).
