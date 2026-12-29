---
title: Cloud coding agents that run on your own subscription
description: Which cloud coding agents run on a Claude, ChatGPT, or Google AI plan you already pay for, and what each charges for the machine.
published: 2026-12-29
updated: 2026-12-29
related: [run-claude-code-in-the-cloud, run-codex-in-the-cloud, run-coding-agents-in-parallel]
faq:
  - q: Can I use my Claude plan with a cloud coding agent?
    a: Yes. Claude Code on the web runs on it with no separate VM charge. Capy, Cloudroom, Conductor Cloud, Jiro, Replicas, Talyn, Tembo, and Vespin also connect to a Claude plan. Devin doesn't.
  - q: Can I use my ChatGPT plan with a cloud coding agent?
    a: Yes. Codex cloud requires a ChatGPT plan, and every multi-agent tool on this page connects to one. Devin takes Go, Plus, Pro, and Business plans, not Free or Enterprise.
  - q: Can I use my Google AI plan?
    a: Yes. Antigravity Remote Agents run on it, and Cloudroom, Jiro, Replicas, Tembo, and Vespin connect to it. In Conductor's cloud workspaces, Antigravity needs a Gemini API key.
  - q: Is a subscription cheaper than an API key?
    a: Depends on how much you run. A subscription is a flat monthly fee with usage caps. An API key bills per token with no weekly cap. Background jobs running all day can burn through the allowance you need for interactive work.
  - q: Can my team share one subscription?
    a: No, give each person their own. Google's Antigravity terms bar sharing or pooling a personal plan, and Anthropic says Pro, Max, and Ultra limits are for ordinary individual use. Use an API key for shared automations.
---

Claude Code on the web, Codex cloud, and Antigravity Remote Agents each run on their own vendor's plan. If you want more than one vendor's agent on plans you already pay for, your options are Capy, Cloudroom, Conductor Cloud, Jiro, Replicas, Talyn, Tembo, and Vespin. Devin takes a ChatGPT plan for its GPT models only.

Your subscription pays for the model; most third-party tools still charge for the cloud machine. We build Vespin, so the tools below are listed alphabetically and every price links to the vendor's page. Everything here was checked on December 29, 2026.

## If you only use one agent

Use the vendor's own cloud. There is no second account to set up.

| Agent | Plan it runs on | Lowest plan with cloud agents | Repositories |
| --- | --- | --- | --- |
| [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) | Claude Pro, Max, Ultra, Team, some Enterprise seats | [$20/mo](https://claude.com/pricing) | GitHub |
| [Codex cloud](https://learn.chatgpt.com/docs/environments/cloud-environments) | ChatGPT Plus, Pro, Business, Enterprise, Edu | [$20/mo](https://learn.chatgpt.com/docs/pricing) | GitHub, GitLab in beta |
| [Antigravity Remote Agents](https://antigravity.google/docs/remote-agents) | Any personal Google plan, some work plans | [Free](https://antigravity.google/pricing) | GitHub, on personal accounts |

Cloud sessions draw from the same plan limits as your laptop. Anthropic charges [nothing extra for the VM](https://code.claude.com/docs/en/claude-code-on-the-web). OpenAI notes that a cloud task [may use more of your allowance](https://learn.chatgpt.com/docs/pricing) than a local message, and an OpenAI API key doesn't include Codex cloud. Antigravity's scheduled cloud automations require Google AI Pro or higher on a personal account.

## If you use more than one

| Tool | Claude plan | ChatGPT plan | Google AI plan | API keys | Tool price |
| --- | --- | --- | --- | --- | --- |
| [Capy](https://docs.capy.ai/models-and-pricing#connections) | Yes | Yes | No | Yes | [Free on your own computer; cloud from $20/mo or prepaid credits](https://capy.ai/pricing) |
| [Cloudroom](https://www.cloudroom.dev/docs/harnesses) | Yes | Yes | Yes | Yes | [Free with 1,000 one-time credits; $50/mo](https://www.cloudroom.dev/pricing) |
| [Conductor Cloud](https://www.conductor.build/docs/cloud/faq) | Yes | Yes | No | Yes | Needs the Pro plan; no extra compute fee today |
| [Devin](https://docs.devin.ai/admin/billing/chatgpt) | No | GPT models only | No | None listed | [$20/mo](https://devin.ai/pricing) |
| [Jiro, by Nori](https://docs.noriagentic.com/sessions/topics/agents-and-customization/) | Yes | Yes | Yes | Yes | [$99/mo for 3 machines](https://docs.noriagentic.com/sessions/topics/usage-and-billing/) |
| [Replicas](https://docs.replicas.dev/admin/credentials) | Yes | Yes | Yes | Yes | [$50/mo, with $50 of machine time](https://docs.replicas.dev/admin/billing) |
| [Talyn](https://www.talyn.dev/features/agents) | Yes | Yes | No | No | [Free for 10 box-hours; $40/mo for 200](https://www.talyn.dev/pricing) |
| [Tembo](https://docs.tembo.io/features/models) | Yes | Yes | Yes | Yes | [$60/mo, with $90 of usage](https://docs.tembo.io/resources/pricing) |
| [Vespin](https://vespin.dev/docs/install) | Yes | Yes | Yes | Yes | Free for now |

Devin still charges its own quota for machine time and any non-GPT model. Without Devin quota or credits, a cloud session won't start even when ChatGPT covers the model.

Capy doesn't use your subscription for code reviews; those draw from Capy's review credits, then its usage rates.

Conductor's cloud workspaces are GitHub-only, and Antigravity in them [needs a Gemini API key](https://www.conductor.build/docs/reference/harnesses). Conductor plans to add usage-based compute pricing later.

Talyn workspaces are single-user. Shared workspaces and SSO [aren't built yet](https://www.talyn.dev/pricing).

For GitLab repos, Devin, Replicas, and Tembo support them; Vespin doesn't.

Two related tools that don't fit the table: [Warp](https://docs.warp.dev/factories/harnesses/) runs Claude Code and Codex in its cloud, but its factory agents don't take a Claude or ChatGPT login (they need an API key, a team endpoint, or Warp billing). [OpenHands](https://docs.openhands.dev/openhands/usage/agent-canvas/acp-agents) is open source and can use an existing Claude Code or Codex login on a server you host yourself.

## What 100 hours of machine time costs

Every tool meters compute differently. Here is the same workload across their published rates: one person running a 4 vCPU machine for 100 hours in a month, using their own model plan.

| Tool | Memory | What 100 hours uses | Plan that covers it |
| --- | --- | --- | --- |
| Capy | 16 GB | 24,000 of 30,000 machine minutes | Lite, $20 |
| Replicas | 16 GB | $48 of $50 included | Developer, $50 |
| Talyn | 8 GB | 125 of 200 box-hours | Pro, $40 |
| Tembo | 8 GB | $26.02 of $90 included | Pro, $60 |

Cloudroom bills by actual CPU and memory load. It estimates [100 credits for a typical hour](https://www.cloudroom.dev/docs/cloud-credits), which puts 100 hours around 10,000 credits ($10 at top-up rates), though heavy builds can burn 500 or more credits an hour. Jiro bills per machine, so hours don't change the price. Conductor adds no compute fee on top of its Pro plan today, and Vespin doesn't charge for compute. Devin's docs don't publish an hourly machine rate.

## What happens when your plan runs out

If you run agents overnight, fallback behavior matters more than machine pricing.

| Tool | At the limit |
| --- | --- |
| Capy | [Follows your setting](https://docs.capy.ai/models-and-pricing#when-a-connection-runs-out): the next connection, Capy credits, or stop |
| Devin | A cloud session [can pause](https://docs.devin.ai/admin/billing/chatgpt) until ChatGPT has usage again |
| Replicas | [Retries on the next account](https://replicas.dev/bring-your-own-key) in your list, up to 10 Claude and 10 ChatGPT |
| Talyn | [Moves to your other subscription](https://www.talyn.dev/features/agents), if you connected one |
| Tembo | [Stops, or falls back](https://www.tembo.io/blog/agent-agnostic-cloud-agents) to your API key or Tembo credits |
| Vespin | A new turn [starts on the next plan or key](https://vespin.dev/docs/install) in your list with room left |

If an API key is next in your fallback order, you'll pay per token once the plan hits its cap. Check the order before leaving a long job running.

## Read the vendor's terms

A tool accepting your plan doesn't mean the plan's vendor approved that tool.

OpenAI has a [sign-in for this](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites). Participating apps can use a Go, Plus, Pro, or Business plan, and you can cap each app's weekly share in ChatGPT's settings. Some tools use Codex's device-code login instead.

Anthropic [lets you sign in to the unmodified Claude Code](https://code.claude.com/docs/en/legal-and-compliance) with your own plan, including where another company hosts it. The same page says developers may not collect or store Claude.ai credentials, or route requests through a user's plan on their behalf.

Google [allows the unmodified Antigravity harness](https://antigravity.google/docs/faq) inside another interface. It doesn't allow Antigravity logins to be used directly in other software.

Ask any tool on this page, ours included, where it keeps your login and whether the agent can read it. In Vespin, plan tokens are stored and [the agent can read them](how-vespin-isolates-coding-agents.md). Talyn says it [keeps the token outside the sandbox](https://www.talyn.dev/features/agents).

## Where Vespin fits

Vespin is an open-source (Apache-2.0), Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff bot that delegates work to Claude Code, Codex, and Antigravity agents in cloud sandboxes or on your own machine. You can cap how much of your Claude or Codex plan agents can use so they leave room for your own work.

Trade-offs: GitHub only, 4 vCPU / 8 GB cloud sandboxes by default, and hosted compute is free for now.

If you only run one agent, its vendor's cloud is simpler. If you need GitLab or larger machines, use one of the other tools above.
