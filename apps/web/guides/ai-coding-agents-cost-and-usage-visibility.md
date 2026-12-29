---
title: How to track and cap AI coding agent costs
description: Where Claude Code, Codex, and Antigravity show what you've used, which limits stop spending, and how seven agent workspaces handle both.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Is a subscription cheaper than an API key?
    a: It depends on how much you run. A plan has a fixed price and usage limits, and an API key bills every token. In Claude Code, `/usage` estimates what a session would cost at API prices. Multiply that by the sessions you run in a month and compare it with the price of a plan.
  - q: Can a coding agent spend money after my plan runs out?
    a: Yes, if you allowed it. Claude usage credits, ChatGPT credits, and Antigravity's AI credit overages all pay for work past the included limits. An API key you've added as a backup bills too.
  - q: Do spending caps stop an agent right away?
    a: Not always. OpenAI says recorded spend can slightly exceed a hard limit, and Google warns of about 10 minutes of overage on a Gemini project cap. Vespin checks a plan's cap when a turn starts, so a turn already running can go past it.
  - q: Does Vespin charge for tokens?
    a: No. Agents run on your own plans and API keys, and the provider bills you. The dollar figures in Vespin are estimates at public API list prices.
  - q: Can I set a dollar budget for each person in Vespin?
    a: No. Vespin caps a Claude or Codex plan by percentage. For a dollar limit, use the provider's own spend controls.
---

Check whether each agent runs on a plan or an API key, then set the cap with whoever sends the bill. A plan has a fixed price and stops at its limits, unless you've turned on paid extra usage. An API key bills every token until a spend limit stops it.

We build Vespin, one of the workspaces compared below.

## Plan or API key

| | Plan | API key |
| --- | --- | --- |
| You pay | A fixed price, plus any extra usage you allow | Per token |
| What runs out | A 5-hour, weekly, or monthly allowance | Your balance or spend limit |
| What to watch | Percent used and the reset time | Dollars |
| Main risk | Agents stop halfway through the day | A large bill |

Dollar figures on a plan are estimates. Claude Code works out its session cost [from token counts at list price](https://code.claude.com/docs/en/costs), and Anthropic says that figure isn't your bill on Pro, Max, or Ultra.

Check which one an agent is signed in with. If `ANTHROPIC_API_KEY` is set in your shell, Claude Code [uses the key instead of your plan](https://code.claude.com/docs/en/authentication) once you approve it, and `claude -p` uses it without asking.

For a team budget, Anthropic reports an average of [about $13 per developer per active day](https://code.claude.com/docs/en/costs) across enterprise deployments of Claude Code, and under $30 for 90% of users. Several agents running at once will cost more than one.

## Claude Code

Run `/usage`. On a plan it shows your limits and [what used them](https://code.claude.com/docs/en/costs#plan-usage-breakdown), split by skills, subagents, plugins, and MCP servers. That breakdown comes from sessions on the machine you're using, so it misses your other devices.

Work past a plan's limits is paid for with usage credits, if you've turned them on. Pro, Max, and Ultra subscribers can set a monthly spend limit for them in [Claude's usage settings](https://claude.ai/settings/usage). Team and Enterprise owners can set [limits for the organization and for each member](https://support.claude.com/en/articles/12005970-manage-usage-credits-for-team-and-seat-based-enterprise-plans).

On an API key, set a [monthly limit for the organization or a workspace](https://platform.claude.com/docs/en/build-with-claude/workspaces) in the Claude Console. For one scripted run, `claude -p --max-budget-usd 5` stops once [estimated spend reaches $5](https://code.claude.com/docs/en/cli-reference). It can go slightly over.

## Codex

Run `/status` in Codex CLI for your remaining limits, or open the [usage dashboard](https://chatgpt.com/codex/settings/usage). [OpenAI's pricing page](https://learn.chatgpt.com/docs/pricing) says local messages and cloud chats share one allowance. After it runs out, you can keep working on credits if your plan supports them.

ChatGPT Business owners and admins can set [monthly credit limits by seat type or member](https://help.openai.com/en/articles/20001155-managing-credits-and-spend-controls-in-chatgpt-business). There's no limit by default. Automatic reload has a separate monthly cap, and leaving it blank means unlimited reloads.

An API key is billed at API prices, outside your ChatGPT plan. OpenAI lets you set a [monthly limit on an organization, a project, or a single key](https://developers.openai.com/api/docs/guides/spend-limits). Turn on the hard limit, because an alert only notifies you.

## Antigravity

Run `/usage` in Antigravity CLI, or `agy usage --json` from a script. Both show [what's left for each group of models and when it resets](https://antigravity.google/docs/cli/commands/usage). Neither covers a Gemini API key, whose usage is in [Google AI Studio](https://aistudio.google.com/usage).

On paid Google AI Pro and Ultra plans, [AI credit overages](https://antigravity.google/docs/plans) decide what happens at the limit. With overages on, Antigravity spends your AI credits. With them off, requests wait for the reset. The setting is **Use AI Credits** in `/config`.

For an API key, AI Studio has [monthly spend caps per project](https://ai.google.dev/gemini-api/docs/billing#project-spend-caps). Google calls them experimental and says to expect about 10 minutes of overage.

## How agent workspaces handle it

A workspace that uses your own plans can show usage across agents, but the provider still sends the bill. One that sells model usage can also cap dollars per person. We read each product's docs on December 29, 2026.

| Workspace | Who bills for models | What you can see | What you can cap |
| --- | --- | --- | --- |
| [Capy](https://docs.capy.ai/models-and-pricing) | Capy, or your own plans and keys | Spend by member, model, and thread | Percentage cap on Claude and Codex accounts; monthly cap on auto-reload |
| [Conductor](https://www.conductor.build/changelog/0.98.0-see-where-your-usage-goes) | Your own plans and keys | Plan limits and estimated cost in a chat; cost and tokens by model and workspace for local work | We found no spend cap in its docs |
| [Devin](https://docs.devin.ai/admin/billing/usage-policies) | Cognition; GPT models can use an eligible ChatGPT plan | Each member's spend against their limit, on Teams | Monthly limits per member on Teams; budgets too on Enterprise |
| [GitHub Copilot](https://docs.github.com/en/billing/concepts/budgets-and-alerts) | GitHub | Metered spend for the accounts you manage | [Per-user budgets](https://docs.github.com/en/copilot/concepts/billing-and-usage/organizations-and-enterprises/budgets) that always stop usage; organization and cost center budgets that can |
| [Grok Build](https://docs.grok.com/build/agents-window/account/teams/pricing) | Grok Build, or your own keys | Team usage and per-member spend | Monthly limits on additional usage, per team and per member |
| [Warp](https://docs.warp.dev/support-and-community/plans-and-billing/usage-and-billing/) | Warp, or your own keys | Cost by response and conversation; per-user usage on Business and Enterprise | Monthly purchase limit; usage limits per team and user on Enterprise |
| [Vespin](https://vespin.dev/docs/usage) | Your own plans and keys | Tokens and estimated API cost by member, model, repository, and agent; percent used on each plan | Percentage cap on Claude and Codex plans |

If you need a dollar limit for each person, look at Devin Teams, Grok Build, Copilot, or Warp Enterprise. Vespin doesn't have one.

Check what a cap covers. Warp's self-serve monthly limit applies to [buying more usage, not to spending the balance you have](https://docs.warp.dev/support-and-community/plans-and-billing/purchasing-usage/). Grok Build's covers additional usage, after the weekly allowance in each seat.

## How it works in Vespin

**Settings › Agents** shows how much of each Claude, Codex, and Google AI plan you've used and when it resets. Antigravity runs on the Google AI plan. The numbers can lag, so choose **Refresh usage** from the plan's menu when you need the latest.

You can add more than one plan or key for each provider and drag them into order. A turn starts on the first one with room. When a plan hits its limit, new turns move to the next plan or key for that provider. If none has room, the turn waits for a reset.

To keep part of a Claude or Codex plan for yourself:

1. Open **Settings › Agents** and choose **Usage cap…** from the plan's menu.
2. Turn on **Cap this plan** and set **Stop at**, such as 80%.
3. Click **Save**.

The cap covers both the 5-hour and weekly limits, and new turns move on when either one reaches it.

There are gaps. Google AI plans and API keys can't be capped. If the next item in your list is an API key, failover starts billing that key, so set a spend limit with its provider first. Agents on your own machine use that machine's login first, and the cap doesn't apply there.

**Settings › Usage** adds up tokens and what they'd cost at API list prices, for up to 90 days. Owners and admins see the whole workspace, and members see their own. For a single agent, click the ring in its message box. The [usage docs](https://vespin.dev/docs/usage) have the details.

## What to set up first

1. List every plan and API key your agents use, and who gets each bill.
2. Put a hard monthly limit on every API key.
3. Decide whether each plan may use paid credits. Turn them off, or give them a monthly limit.
4. Run a normal week, then look at which models and agents used the most.

If one agent on one plan covers your work, `/usage` or `/status` is enough. You don't need another tool for this.
