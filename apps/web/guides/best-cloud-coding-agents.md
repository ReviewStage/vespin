---
title: The best cloud coding agents that run on your own subscription
description: Claude Code on the web, Codex cloud, Cursor (now Grok Build), Capy, AQ, Replicas, and Vespin compared. Which agents each one runs, whose plan pays for the model, and the price.
published: 2026-12-29
updated: 2026-12-29
related: [run-claude-code-in-the-cloud, run-codex-in-the-cloud, run-coding-agents-in-parallel]
faq:
  - q: Which cloud coding agents can use my Claude plan?
    a: Claude Code on the web, Capy, AQ, Replicas, and Vespin. Capy and Vespin take a token from `claude setup-token`, and Replicas signs in through Claude in your browser.
  - q: Which ones can use my ChatGPT plan?
    a: Codex cloud, Capy, AQ, Replicas, and Vespin. Codex cloud needs Plus or higher. Replicas and Vespin sign in with a device code, which you first turn on in ChatGPT's security settings.
  - q: Does my subscription cover the cloud machine too?
    a: On Claude Code on the web and Codex cloud, yes. Both include the cloud machine in your plan, though Codex cloud tasks can use more of your ChatGPT allowance than local messages. Capy, AQ, and Replicas bill for machine time on top of your subscription. Vespin is free for now, cloud sandboxes included.
  - q: Is there a free cloud coding agent?
    a: Vespin is free for now, and you bring your own plan or API key for the model. AQ's free plan includes a cloud machine for 7 days or 10 hours, whichever comes first. Replicas gives a new organization $100 of usage and asks for a card. Capy's free plan runs agents on your own computer, so cloud threads need a paid plan or credits.
  - q: What happened to Cursor Cloud Agents?
    a: They're now called Grok Build cloud agents. [Cursor's site](https://cursor.com/cloud) says Cursor is now Grok Build, and its cloud agent docs have moved to docs.grok.com.
---

If you only use Claude Code, use Claude Code on the web. If you only use Codex, use Codex cloud. Both come with the plan you already pay for. If you want to run both in one place on your own subscriptions, look at AQ, Replicas, or Vespin.

We build Vespin. The facts about everyone else come from their own sites, checked on December 29, 2026.

## The tools side by side

| Tool | Agents | Model runs on | Price |
| --- | --- | --- | --- |
| [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) | Claude Code | Your Claude plan | Included with [Pro](https://claude.com/pricing), $20/mo, and higher |
| [Codex cloud](https://learn.chatgpt.com/docs/cloud) | Codex | Your ChatGPT plan | Included with [Plus](https://learn.chatgpt.com/docs/pricing), $20/mo, and higher |
| [Grok Build cloud agents](https://docs.grok.com/build/agents-window/cloud-agent) (formerly Cursor) | Grok Build | Your Grok plan | Included with [Premium](https://grok.com/pricing), $30/mo, and higher |
| [Capy](https://capy.ai/pricing) | Capy's own, on Claude, GPT, and other models | Your Claude, ChatGPT, Copilot, or SuperGrok plan, API keys, or Capy credits | From $20/mo per organization, or prepaid credits |
| [AQ](https://aq.dev/pricing/) | Claude Code, Codex, Grok Build, Antigravity, Devin, and more | Your own plans, or AQ credits | Free trial of a cloud machine, then from $20/mo per company |
| [Replicas](https://replicas.dev/pricing) | Claude Code, Codex, Grok Build, OpenCode, Pi, and more | Your own plans or API keys | $100 of trial usage, then from $50/mo |
| [Vespin](https://vespin.dev) | Claude Code, Codex, Antigravity, Grok Build | Your Claude, ChatGPT, or Google AI plan, or API keys | Free for now |

Prices are monthly, before tax.

## Your subscription covers the model, not always the machine

Running a cloud agent has two costs: the model and the VM. Your Claude or ChatGPT plan covers the model. Claude Code on the web and Codex cloud include the VM in that plan, and Vespin doesn't charge for sandboxes right now. Capy, AQ, and Replicas bill for machine time on top.

Parallel runs still come out of the same quota. Five agents running at once burn through your plan limits about five times as fast, wherever you host them.

## Claude Code on the web

Anthropic runs Claude Code on its own machines. Start a session from the browser, your phone, or a terminal, and pull it back locally with `claude --teleport`. It only runs Claude Code and only works with GitHub repos. Here's [how to set it up](run-claude-code-in-the-cloud.md).

## Codex cloud

Same idea from OpenAI. Start a task in ChatGPT on the web, desktop, or phone, close your laptop, and come back to a diff. It works with GitHub and GitLab (beta). It only runs Codex, and an API key alone [doesn't get you in](https://learn.chatgpt.com/docs/pricing). Here's [how to set it up](run-codex-in-the-cloud.md).

## Cursor Cloud Agents, now Grok Build

[Cursor is now Grok Build](https://cursor.com/cloud), and its cloud agents moved with it. They support GitHub, GitLab, Bitbucket, and Azure DevOps. Agents can use a desktop and browser and send back screenshots and video of what they changed. Usage comes out of your Grok plan, and Free and Plus don't include cloud agents. If you already live in that editor, stay there.

## Capy

Capy runs its own agent on whichever model you pick, so you aren't running Codex itself. Claude plans go through [Anthropic's Claude Agent SDK](https://docs.capy.ai/models-and-pricing#subscriptions). A long-lived agent called a [Captain](https://docs.capy.ai/captains) can run a group of threads for you.

The $20 plan covers your whole organization, with $20 of model usage and [7,500 minutes on the default machine](https://capy.ai/pricing). Pick it if you want some model usage included and don't want to pay per seat.

## AQ

AQ runs the most vendor agents of anything here, including Kimi Code and Devin. Your team works in the same threads as the agents, with agents signed in on your own accounts. It also has bots with scheduled or event-driven routines, triggered by a schedule, Gmail, Linear, GitHub, meetings, or webhooks.

[Lite is $20 a month](https://aq.dev/pricing/) for the whole company with 75 machine hours, and Pro is $100 with 350. Running agents on your own Mac is free. Running them on your own servers takes the Enterprise plan.

## Replicas

Replicas starts agents from Slack, Linear, GitHub, GitLab, a schedule, or its API. Each task gets its own Linux VM. It [doesn't sell model usage](https://replicas.dev/pricing), so you connect your own plans or keys.

You pay by the minute, starting at $0.004, and seats are free. The cheapest plan is $50 a month and includes $50 of usage. Enterprise can run agents in your own cloud account, so look here first if your code can't leave your network.

## Vespin

Vespin is a Slack-style workspace and decision inbox (macOS, web, and iOS in [TestFlight](https://testflight.apple.com/join/GFCeHZ9K)). You tell your Chief of Staff what you want, and it delegates the work to Claude Code, Codex, Antigravity, or Grok Build agents. Each agent runs in [its own cloud sandbox](https://vespin.dev/docs/cloud-environment) or on [your own machine](https://vespin.dev/docs/machines), and anything that needs your call lands in [your inbox](https://vespin.dev/docs/inbox).

It's [Apache-2.0](https://github.com/ReviewStage/vespin) and free for now.

Trade-offs: GitHub repos only, we don't sell model usage, and Grok Build needs an API key. If you only run one agent at a time, skip it and use your vendor's own cloud.

## How to pick

| You want | Use |
| --- | --- |
| Only Claude Code | Claude Code on the web |
| Only Codex | Codex cloud |
| Bitbucket or Azure DevOps | Grok Build |
| Model usage included, no per-seat price | Capy |
| The most vendor agents, or bots with scheduled routines | AQ |
| Agents in your own cloud account, or started from Linear or GitLab | Replicas |
| Open source, with a Chief of Staff and one inbox | Vespin |

Try the same small task from your own repo in two of them. If the agent can't install your dependencies and run your tests, it can't check its own work.

If you'd rather run agents on your own machine, see [tools for running agents in parallel](run-coding-agents-in-parallel.md).
