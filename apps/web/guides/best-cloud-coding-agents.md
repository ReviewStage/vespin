---
title: The best cloud coding agents, and which ones run on your own subscription
description: Claude Code on the web, Codex cloud, Cursor (now Grok Build), Capy, AQ, Replicas, and Vespin compared on agents, whose plan pays for the model, and price.
published: 2026-12-29
updated: 2026-12-29
related: [run-claude-code-in-the-cloud, run-codex-in-the-cloud, run-coding-agents-in-parallel]
faq:
  - q: Which cloud coding agents can use my Claude plan?
    a: Claude Code on the web, Capy, AQ, Replicas, and Vespin. On Capy and Replicas you can connect it with a token from `claude setup-token`, and Vespin takes that token too.
  - q: Which ones can use my ChatGPT plan?
    a: Codex cloud, Capy, AQ, Replicas, and Vespin. Codex cloud needs Plus or higher. Replicas and Vespin sign in with a device code, which you first turn on in ChatGPT's security settings.
  - q: Does my subscription cover the cloud machine too?
    a: On Claude Code on the web, yes. Anthropic has no separate charge for the VM. Capy, AQ, and Replicas charge for machine time whichever plan pays for the model. Vespin doesn't charge for either.
  - q: Is there a free cloud coding agent?
    a: Vespin is free, and you pay for the model through your own plan or API key. AQ's free plan includes a cloud machine for 7 days or 10 hours, whichever comes first. Replicas gives a new organization $100 of usage and asks for a card. Capy's free plan runs agents on your own computer, so cloud threads need a paid plan or credits.
  - q: What happened to Cursor Cloud Agents?
    a: They're now called Grok Build cloud agents. [Cursor's site](https://cursor.com/cloud) says Cursor is now Grok Build, and its cloud agent docs have moved to docs.grok.com.
---

If you use one coding agent and already pay for its plan, start with that vendor's own cloud: Claude Code on the web for a Claude plan, or Codex cloud for a ChatGPT plan. If you want Claude Code and Codex in the same place on the plans you already have, look at Capy, AQ, Replicas, or Vespin.

We build Vespin, so read our section with that in mind. We haven't ranked the tools, and we took the facts about the others from their own sites on December 29, 2026.

## Two bills to check

A cloud coding agent costs money in two places: the model, and the machine it runs on. "Bring your own subscription" covers only the first. The agent signs in with your Claude or ChatGPT plan, its usage counts against that plan's limits, and the tool may still charge you for the machine.

Running several agents at once also uses up the same plan faster. Anthropic says [parallel cloud sessions consume its rate limits proportionately](https://code.claude.com/docs/en/claude-code-on-the-web#limitations), and OpenAI says [cloud tasks may use more of your allowance than local messages](https://learn.chatgpt.com/docs/pricing).

## The tools side by side

| Tool | Agents | Model runs on | Price of the tool |
| --- | --- | --- | --- |
| [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) | Claude Code | Your Claude plan | Included with [Pro](https://claude.com/pricing), $20/mo, and higher |
| [Codex cloud](https://learn.chatgpt.com/docs/cloud) | Codex | Your ChatGPT plan | Included with [Plus](https://learn.chatgpt.com/docs/pricing), $20/mo, and higher |
| [Grok Build cloud agents](https://docs.grok.com/build/agents-window/cloud-agent) (formerly Cursor) | Grok Build | Your Grok plan | Included with [Premium](https://grok.com/pricing), $30/mo, and higher |
| [Capy](https://capy.ai/pricing) | Capy's own, on Claude, GPT, and other models | Your Claude, ChatGPT, Copilot, or SuperGrok plan, API keys, or Capy credits | From $20/mo per organization, or prepaid credits |
| [AQ](https://aq.dev/pricing/) | Claude Code, Codex, Grok Build, Antigravity, Devin, and more | Your own plans, or AQ credits | Free trial of a cloud machine, then from $20/mo per company |
| [Replicas](https://replicas.dev/pricing) | Claude Code, Codex, Grok Build, OpenCode, Pi, and more | Your own plans or API keys | $100 of trial usage, then from $50/mo |
| [Vespin](https://vespin.dev) | Claude Code, Codex, Antigravity, Grok Build | Your Claude, ChatGPT, or Google AI plan, or API keys | Free |

Prices are for monthly billing, before tax.

## Clouds from the agent's own vendor

[Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) runs each session on a machine Anthropic manages, with no separate charge for it. You can start one from a browser, the Claude phone app, the desktop app, or a terminal, and pull a session back into your terminal with `claude --teleport`. Cloning and opening pull requests need GitHub. It runs only Claude Code. We have [a separate guide to setting it up](run-claude-code-in-the-cloud.md).

[Codex cloud](https://learn.chatgpt.com/docs/cloud) gives each task its own workspace, which keeps going while your computer sleeps. It works from ChatGPT on the web, desktop, and phone, and connects to GitHub or GitLab. An API key alone doesn't get you [cloud features](https://learn.chatgpt.com/docs/pricing), and it runs only Codex. [Our Codex guide](run-codex-in-the-cloud.md) covers the steps.

Cursor Cloud Agents are now [Grok Build cloud agents](https://docs.grok.com/build/agents-window/cloud-agent). They support the most Git hosts of the three: GitHub, GitLab, Bitbucket, and Azure DevOps. An agent can work across several repositories, control a desktop and browser, and send back screenshots and video. You can start one from Slack, Linear, GitHub, or the iOS and Android apps. Usage comes out of your Grok plan, and the Free and Plus plans don't include cloud agents. If your team already works in that editor, this is the one that fits it.

## Clouds that take your own subscriptions

### Capy

[Capy](https://capy.ai) runs its own agent on the model you pick. That's different from running Codex itself, though a Claude plan does go through [Anthropic's Claude Agent SDK](https://docs.capy.ai/models-and-pricing#subscriptions). You can connect a Claude, ChatGPT, GitHub Copilot, or SuperGrok plan. A long-lived agent called a [Captain](https://docs.capy.ai/captains) can direct a group of threads for you.

Capy charges per organization, with unlimited members. The $20 Lite plan includes 30,000 machine minutes, which is [7,500 minutes on the default machine](https://capy.ai/pricing), and $20 of model usage. It suits a team that wants one price for everyone with some model usage included.

### AQ

[AQ](https://aq.dev) has the widest choice of vendor agents here, including Cursor, Kimi Code, and Devin alongside Claude Code and Codex. Teammates work in the same threads as the agents, and each person's messages run on their own accounts. Its bots also handle work outside code, such as support inboxes and weekly reports.

[Plans are per company](https://aq.dev/pricing/) with unlimited members. Lite is $20 a month with 75 hours on a standard machine, and Pro is $100 with 350 hours. Agents on your own Mac are free on every plan, while running them on your own servers needs Enterprise.

### Replicas

[Replicas](https://replicas.dev) is built for engineering teams that start work from the tools they already use: Slack, Linear, GitHub, GitLab, an automation, or an API call. Each task gets its own Linux VM. It [doesn't resell model usage](https://replicas.dev/pricing), so you connect your own plans or keys.

You pay for the minutes a workspace runs, from $0.004 a minute within your included usage, and seats don't change the bill. The Developer plan is $50 a month with $50 of usage. Enterprise can run agents in your own cloud account, which is a reason to choose it if code can't leave your network.

### Vespin

[Vespin](https://vespin.dev) runs Claude Code, Codex, Antigravity, and Grok Build, each cloud agent [in a sandbox of its own](how-vespin-isolates-coding-agents.md). Long-lived managers each own an area of work and start agents on it, and anything that needs your decision goes to [one inbox](how-the-vespin-inbox-works.md). Agents can also run [on your own Mac or a Linux server](where-vespin-agents-run.md).

It's free, and [open source](https://github.com/ReviewStage/vespin) under Apache-2.0. Grok Build runs only on an API key. There's a Mac app and a web app, and the iPhone app is [a TestFlight beta](https://testflight.apple.com/join/GFCeHZ9K).

Vespin works with GitHub repositories only, so use Replicas or Codex cloud for GitLab. We don't sell model usage either, so you need a plan or an API key before an agent can start. For one agent at a time, a vendor's own cloud has less to set up.

## Which one to pick

| If you | Look at |
| --- | --- |
| Pay for Claude and use only Claude Code | Claude Code on the web |
| Pay for ChatGPT and use only Codex | Codex cloud |
| Work in Cursor, now Grok Build, or use Bitbucket or Azure DevOps | Grok Build cloud agents |
| Want model usage included in one price for the organization | Capy |
| Want the most vendor agents, or bots for work outside code | AQ |
| Start work from Slack, Linear, or GitLab, or need your own cloud account | Replicas |
| Want an open-source tool, with managers that hand out work and one inbox | Vespin |

Several of these have a free plan or trial, so try the same small task from your own repository in two of them. Check that the agent can install your dependencies and run your tests, since a cloud agent that can't do that can't check its own work.

If you'd rather keep agents on your own machine, [our guide to running agents in parallel](run-coding-agents-in-parallel.md) covers the local apps.
