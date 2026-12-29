---
title: Cloud coding agents that run on your own subscription
description: Which cloud coding agents run on a Claude, ChatGPT, or Antigravity plan you already pay for, and what each one charges for the machine.
published: 2026-12-29
updated: 2026-12-29
related: [run-claude-code-in-the-cloud, run-codex-in-the-cloud, run-coding-agents-in-parallel]
faq:
  - q: Can I use my Claude plan with a cloud coding agent?
    a: Yes. Claude Code on the web runs on it with no separate charge for the VM. Capy, Cloudroom, Conductor Cloud, Jiro, Replicas, Talyn, Tembo, and Vespin also connect to a Claude plan. Devin doesn't.
  - q: Can I use my ChatGPT plan with a cloud coding agent?
    a: Yes. Codex cloud needs a ChatGPT plan, and every multi-agent tool on this page connects to one. Devin takes Go, Plus, Pro, and Business plans, but not Free or Enterprise.
  - q: Can I use my Google AI plan?
    a: Yes. Antigravity's Remote Agents run on it, and Cloudroom, Jiro, Replicas, Tembo, and Vespin connect to it. In Conductor's cloud workspaces, Antigravity needs a Gemini API key.
  - q: Is a subscription cheaper than an API key?
    a: It depends on how much you run. A subscription has a flat price and usage limits. An API key bills every token and has no weekly plan limit. Scheduled jobs that run all day can use up the limits you need for your own work.
  - q: Can my team share one subscription?
    a: Give each person their own. Google's Antigravity terms bar sharing or pooling a personal plan, and Anthropic says its Pro, Max, and Ultra limits assume ordinary, individual use. For shared automations, use an API key.
---

Claude Code on the web, Codex cloud, and Antigravity's Remote Agents each run on their own vendor's plan. To run more than one vendor's agent on plans you already have, look at Capy, Cloudroom, Conductor Cloud, Jiro, Replicas, Talyn, Tembo, or Vespin. Devin accepts a ChatGPT plan for its GPT models only.

Your plan pays for the model. Most of these tools charge separately for the machine the agent runs on. We make Vespin, so the tools below are in alphabetical order, and each price links to the vendor's own page. We checked them all on December 29, 2026.

## If you only use one agent

Use its vendor's cloud. There's no second account to set up.

| | Plan it runs on | Lowest plan with cloud agents | Repositories |
| --- | --- | --- | --- |
| [Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) | Claude Pro, Max, Ultra, Team, some Enterprise seats | [$20/mo](https://claude.com/pricing) | GitHub |
| [Codex cloud](https://learn.chatgpt.com/docs/environments/cloud-environments) | ChatGPT Plus, Pro, Business, Enterprise, Edu | [$20/mo](https://learn.chatgpt.com/docs/pricing) | GitHub, GitLab in beta |
| [Antigravity Remote Agents](https://antigravity.google/docs/remote-agents) | Any personal Google plan, some work plans | [Free](https://antigravity.google/pricing) | GitHub, on personal accounts |

Cloud work counts against the same limits as work on your laptop. Anthropic says there's [no separate charge for the VM](https://code.claude.com/docs/en/claude-code-on-the-web). OpenAI says a cloud task [may use more of your allowance](https://learn.chatgpt.com/docs/pricing) than a local message. An OpenAI API key doesn't get you Codex cloud. Antigravity's scheduled cloud automations need Google AI Pro or higher on a personal account.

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

A few of those cells need more than a word.

Devin still charges its own quota for machine time and for any model that isn't GPT. A cloud session won't start without Devin quota or credits, even when ChatGPT is paying for the model.

Capy won't use your subscription for code reviews. Those draw on Capy's review credits, then its usage rates.

Conductor's cloud workspaces support GitHub only, and Antigravity in them [needs a Gemini API key](https://www.conductor.build/docs/reference/harnesses). It says it plans to add usage-based pricing for cloud compute.

Talyn gives each person their own workspaces. Shared workspaces and SSO [aren't built yet](https://www.talyn.dev/pricing).

If your code is on GitLab, Devin, Replicas, and Tembo support it. Vespin doesn't.

[Warp](https://docs.warp.dev/factories/harnesses/) runs Claude Code and Codex in its cloud too, but its factory agents don't accept a ChatGPT or Claude sign-in. They need an API key, a team endpoint, or Warp's own billing. [OpenHands](https://docs.openhands.dev/openhands/usage/agent-canvas/acp-agents) is open source, and on a server you run it can use the Claude Code or Codex login already there.

## What 100 hours of machine time costs

Every vendor meters differently, so here's one workload priced with their published rates: one person, 100 hours of a running 4 vCPU machine in a month, with the model on your own plan.

| Tool | Memory | What 100 hours uses | Plan that covers it |
| --- | --- | --- | --- |
| Capy | 16 GB | 24,000 of 30,000 machine minutes | Lite, $20 |
| Replicas | 16 GB | $48 of $50 included | Developer, $50 |
| Talyn | 8 GB | 125 of 200 box-hours | Pro, $40 |
| Tembo | 8 GB | $26.02 of $90 included | Pro, $60 |

Cloudroom charges by how hard the machine works. It estimates [100 credits for a typical hour](https://www.cloudroom.dev/docs/cloud-credits), so 100 hours is about 10,000 credits, or $10 at its top-up price. Heavy builds can use 500 or more an hour. Jiro charges per machine, so the hours don't change the bill. Conductor charges no compute fee on top of its Pro plan today, and Vespin doesn't charge for compute. Devin's docs don't give an hourly machine rate we could use.

## What happens when your plan runs out

This matters more than the price if you run agents overnight.

| Tool | At the limit |
| --- | --- |
| Capy | [Follows your setting](https://docs.capy.ai/models-and-pricing#when-a-connection-runs-out): the next connection, Capy credits, or stop |
| Devin | A cloud session [can pause](https://docs.devin.ai/admin/billing/chatgpt) until ChatGPT has usage again |
| Replicas | [Retries on the next account](https://replicas.dev/bring-your-own-key) in your list, up to 10 Claude and 10 ChatGPT |
| Talyn | [Moves to your other subscription](https://www.talyn.dev/features/agents), if you connected one |
| Tembo | [Stops, or falls back](https://www.tembo.io/blog/agent-agnostic-cloud-agents) to your API key or Tembo credits |
| Vespin | A new turn [starts on the next plan or key](https://vespin.dev/docs/install) in your list with room left |

If an API key is next in line, you'll pay for those tokens. Check the order before you leave a job running.

## Read the vendor's terms

A tool accepting your plan doesn't mean the plan's vendor approved that tool.

OpenAI has a [sign-in for this](https://help.openai.com/en/articles/20001542-using-your-chatgpt-plan-in-other-apps-and-sites). Participating apps can use a Go, Plus, Pro, or Business plan, and you can cap each app's weekly share in ChatGPT's settings. Some tools use Codex's device-code login instead.

Anthropic [lets you sign in to the unmodified Claude Code](https://code.claude.com/docs/en/legal-and-compliance) with your own plan, including where another company hosts it. The same page says developers may not collect or store Claude.ai credentials, or route requests through a user's plan on their behalf.

Google [allows the unmodified Antigravity harness](https://antigravity.google/docs/faq) inside another interface. It doesn't allow Antigravity logins to be used directly in other software.

Ask any tool on this page, ours included, where it keeps your login and whether the agent can read it. In Vespin, plan tokens are stored and [the agent can read them](how-vespin-isolates-coding-agents.md). Talyn says it [keeps the token outside the sandbox](https://www.talyn.dev/features/agents).

## Where Vespin fits

Vespin is an open-source, Slack-style workspace and decision inbox. A Chief of Staff bot delegates your work to Claude Code, Codex, and Antigravity agents, each in its own cloud sandbox or on your own machine. You can set a cap on a Claude or Codex plan so agents leave some of it for you.

It works with GitHub only, and cloud sandboxes have 4 vCPUs and 8 GB of memory by default. The hosted version is free for now.

If you use one agent, its vendor's cloud is simpler. If you need GitLab or bigger machines, pick one of the others.
