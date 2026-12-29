---
title: "Vespin vs. Capy"
description: How Vespin and Capy differ on agents, price, license, machines, and code review, and when to pick Capy.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, where-vespin-agents-run, how-the-vespin-inbox-works]
faq:
  - q: Is Capy open source?
    a: No, and [Capy's own fact page](https://capy.ai/llm-info) says so. Vespin is, under [Apache-2.0](https://github.com/ReviewStage/vespin/blob/main/LICENSE).
  - q: Can I use my Claude or ChatGPT plan with both?
    a: Yes. Capy connects [Claude Pro and Max, Codex, GitHub Copilot, and SuperGrok subscriptions](https://docs.capy.ai/models-and-pricing#subscriptions). Vespin connects Claude, ChatGPT, and Google AI plans. Both take API keys.
  - q: Do agents keep running when my laptop is closed?
    a: Yes in both, if they run in the cloud. Capy's cloud machines need a paid plan or credits. Vespin's are free for now.
  - q: Do they work with GitLab?
    a: No. [Capy](https://docs.capy.ai/integrations/github) and Vespin both work with GitHub only.
  - q: Is there an iPhone app?
    a: Both are in beta on TestFlight. Here's [ours](https://testflight.apple.com/join/GFCeHZ9K), and here's [what Capy says about its own](https://docs.capy.ai/faq#is-there-a-mobile-app). Both also work in a phone's browser.
---

Vespin is an open-source, Slack-style workspace and decision inbox that runs Claude Code, Codex, Antigravity, and Grok Build on your own plans or keys. Capy is a closed-source workspace that runs its own agent across many models, with paid plans for cloud machines and code review.

We build Vespin, so take our view with a grain of salt. Every Capy fact below was checked against its site and docs on December 29, 2026.

| | Vespin | Capy |
| --- | --- | --- |
| Agents | Claude Code, Codex, Antigravity, Grok Build | [Capy's own agent](https://capy.ai/compare/capy-vs-replicas), many models |
| Price | Free for now | [Free on your own computers, from $20/mo for cloud](https://capy.ai/pricing) |
| Model usage | Your plans or API keys | Your plans or API keys, or Capy credits at list price |
| Cloud | A sandbox per agent | A Linux microVM per thread |
| Your machines | Apple silicon Mac, Linux | [Mac, Windows, Linux](https://docs.capy.ai/dock) |
| Apps | macOS, web, iOS beta, CLI | [macOS, Windows, Linux, web, iOS beta, CLI](https://capy.ai/llm-info) |
| Long-lived agents | Chief of Staff, managers | [Captains](https://docs.capy.ai/captains) |
| Built-in code review bot | No | [Yes](https://docs.capy.ai/review) |
| Git host | GitHub | GitHub |
| License | Apache-2.0 | Closed source |

## Agents

Vespin runs the native harnesses. Claude runs in Claude Code, GPT runs in Codex, and Gemini runs in Antigravity. You can put two on the same task and have Codex review what Claude Code wrote.

Capy has one agent and you pick the model. Its [list](https://docs.capy.ai/models-and-pricing#models) is longer than ours and includes DeepSeek, Kimi, GLM, and Qwen. If you connect a Claude plan, those models [run on the Claude Agent SDK](https://docs.capy.ai/models-and-pricing#subscriptions).

If you already like Claude Code or Codex, use Vespin. If you want to switch between lots of models, use Capy.

## Price

Vespin is free for now, cloud sandboxes included. You pay Anthropic, OpenAI, or Google for the model through your own plan or key. Grok Build needs an API key.

Capy is free if agents run on your own computers. For cloud machines you need a plan or prepaid credits. A plan covers your whole team, with no per-seat price, and yearly billing is 20% off.

| [Capy plan](https://capy.ai/pricing) | Monthly | Machine minutes | Review credits | Model usage |
| --- | --- | --- | --- | --- |
| Lite | $20 ($1 the first week) | 30,000 | 250 | $20 |
| Pro | $100 | 150,000 | 1,250 | $100 |
| Max | $200 | 300,000 | 2,500 | $200 |

Bigger machines burn through minutes faster. The default machine has 4 CPUs and 16 GB of memory and uses 4 machine minutes per real minute, so Lite gets you 125 hours. Those minutes count even when the model runs on your own subscription.

Capy also has four free models. Three of them [show ads in the app and only work in the US, Canada, the UK, and Australia](https://capy.ai/llm-info).

## Cloud and local

In Vespin, agents default to cloud sandboxes, and you can [add a Mac or a Linux server](https://vespin.dev/docs/machines). Cloud agents can also run commands on your Mac when they need Xcode or something else that only lives locally. We ask before running them unless you turn that off.

Capy can [move a thread between your computer and the cloud](https://docs.capy.ai/desktop) mid-task. Paid plans can also run cloud threads [on your own servers](https://docs.capy.ai/docks), though Capy still runs the agent. Pro and Max plans can rent [cloud iPhones and Android phones](https://docs.capy.ai/cloud-phones) for mobile testing. We don't offer cloud phones.

## Running many agents

In Vespin, you message your Chief of Staff and it hands the work to other agents. You can also set up [managers](https://vespin.dev/docs/managers), long-lived agents that each own an area like infra or docs and remember what they learn. You talk to them in threads, like Slack.

Capy's version is a [Captain](https://docs.capy.ai/captains). It runs a crew of threads, keeps its plan and rules in files, and can work toward a number like a test pass rate. You can cap what it spends.

The bigger difference is how you find out an agent needs you. Vespin puts every decision, to-do, and review in [one inbox](how-the-vespin-inbox-works.md), and you answer there. Capy marks the thread "Needs you", and a Captain collects those requests for its own crew.

## When to pick Capy

- You want a built-in bot that [reviews pull requests on open or on every push](https://docs.capy.ai/review) and comments on GitHub. In Vespin you'd wire that up yourself with an automation.
- Your team is on Windows or Linux and wants a desktop app. Ours is only for Apple silicon Macs; everyone else uses the web app.
- Your company needs [SOC 2](https://docs.capy.ai/admin/security) or [single sign-on](https://docs.capy.ai/admin/single-sign-on) today. We don't have either yet. On Capy, single sign-on is a $100/mo add-on unless you're on Enterprise.

## When to pick Vespin

- You want the actual Claude Code, Codex, or Antigravity harnesses running in the cloud on a plan you already pay for.
- You want the source code. Everything is [on GitHub](https://github.com/ReviewStage/vespin) under Apache-2.0, so you can fork or self-host it.
- You run enough agents in parallel that you want a Chief of Staff, managers, and one decision inbox instead of babysitting separate chats.

Both are free to try. If neither fits, see our breakdown of [other tools for running coding agents in parallel](run-coding-agents-in-parallel.md).
