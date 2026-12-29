---
title: "Devin alternatives: cloud coding agents compared"
description: Claude Code on the web, Codex cloud, Grok Build (formerly Cursor), Capy, OpenHands, and Vespin next to Devin. What each costs, whose agents it runs, and who pays for the model.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: How much does Devin cost?
    a: "[Pro is $20 a month, Max is $200, and Teams is $80 for up to 100 members](https://devin.ai/pricing). Enterprise pricing is custom. There's a Free plan, but cloud agents start on Pro."
  - q: Can I use my Claude or ChatGPT plan with Devin?
    a: "ChatGPT, yes. You can [link a Go, Plus, Pro, or Business plan](https://docs.devin.ai/admin/billing/chatgpt) to pay for GPT models on Pro, Max, and Teams. Devin's billing docs don't offer the same for a Claude plan. Capy and Vespin take both."
  - q: Is there an open-source alternative to Devin?
    a: Yes. OpenHands is MIT and Vespin is Apache-2.0. OpenHands has setup guides for hosting it yourself. You can fork or self-host Vespin too, but our docs cover the hosted version.
  - q: What happened to Cursor's cloud agents?
    a: "They're still around. [Cursor was renamed Grok Build](https://grok.com/news/cursor-is-now-grok-build) on November 30, 2026, and cloud agents need its Premium plan or higher."
  - q: Which alternatives work with GitLab or Bitbucket?
    a: Grok Build and OpenHands Cloud work with both, and so does Devin. Codex cloud works with GitHub and GitLab. Claude Code on the web, Capy, and Vespin are built around GitHub.
---

If you already pay for Claude or ChatGPT, use the cloud agent that comes with it. If you want to host everything yourself, use OpenHands. If you want models from several vendors on your own subscriptions, look at Capy and Vespin. If your team already works in Cursor, its cloud agents are now part of Grok Build.

We build Vespin, so we're biased. Prices and features link to each company's own pages, and we checked them on December 29, 2026.

## Side by side

| Tool | Agents | Price | Who pays for the model | Git hosts | License |
| --- | --- | --- | --- | --- | --- |
| Devin | Devin | From $20/mo; Teams $80/mo | Devin allowance or credits; ChatGPT plan for GPT models | GitHub, GitLab, Bitbucket | Hosted service |
| Claude Code on the web | Claude Code | From $20/mo | Your Claude plan | GitHub | Hosted service |
| Codex cloud | Codex | From $20/mo | Your ChatGPT plan | GitHub, GitLab | Hosted service |
| Grok Build cloud agents | Grok Build | From $30/mo | Included for its own models; API prices for the rest | GitHub, GitLab, Bitbucket, Azure DevOps | Hosted service |
| Capy | Capy | From $20/mo per organization | Included usage, credits, or your own plan or key | GitHub.com | Hosted service |
| OpenHands | OpenHands, Claude Code, Codex, more | Free to self-host; Teams $500/mo | Your own plan or key | GitHub, GitLab, Bitbucket on its cloud | MIT |
| Vespin | Claude Code, Codex, Antigravity, Grok Build | Free for now | Your own plan or key | GitHub | Apache-2.0 |

Prices are monthly rates before tax. Some cost less if you pay for a year.

## Devin

Devin is Cognition's own agent, running on Cognition's machines. You get Linux VMs by default, and [macOS](https://docs.devin.ai/onboard-devin/environment/macos-support) or [Windows](https://docs.devin.ai/onboard-devin/environment/windows-support) if you need them. [Outposts](https://docs.devin.ai/cloud/outposts/overview) runs the commands and file edits on your own machines, but the model calls and planning stay in Devin's cloud.

[Pro and Max](https://devin.ai/pricing) are for one person each and come with a usage allowance. Teams is a flat $80 a month for up to 100 people. That $80 [turns into credits everyone shares](https://docs.devin.ai/admin/billing/self-serve), and nobody gets their own allowance, so a busy team will need to top up.

You can [link a ChatGPT plan](https://docs.devin.ai/admin/billing/chatgpt) to cover GPT models. Machine time and every other model still come out of your Devin quota or credits.

Stay on Devin if you want one company to sell you the agent, the machines, and the support. Leave if you want to run Claude Code or Codex themselves, use your Claude plan, or read the source.

## Claude Code on the web

[Claude Code on the web](https://code.claude.com/docs/en/claude-code-on-the-web) runs each session in a VM that Anthropic manages. It comes with Claude's paid plans, [starting with Pro at $20 a month](https://claude.com/pricing), and the VM costs nothing extra. Sessions use up the same limits as the rest of your Claude usage.

On Team and Enterprise you can [share a session with your organization](https://code.claude.com/docs/en/share-sessions). It only runs Claude Code, and it needs GitHub to open a pull request. Our [Claude Code guide](run-claude-code-in-the-cloud.md) has the setup steps.

## Codex cloud

[Codex cloud](https://learn.chatgpt.com/docs/cloud) runs each task in its own workspace, and you start tasks from ChatGPT. It comes with [ChatGPT Plus at $20 a month](https://learn.chatgpt.com/docs/pricing) and up. Free, Go, and API keys don't get it. Cloud tasks and local Codex share one allowance.

It only runs Codex. Our [Codex guide](run-codex-in-the-cloud.md) covers it in more detail.

## Grok Build, formerly Cursor

[Cloud agents](https://docs.grok.com/build/agents-window/cloud-agent) run in isolated VMs, and your team can steer the same agent from Slack, Microsoft Teams, Jira, or Linear. You can also run the commands and file edits on [your own machines](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted).

You need [Premium at $30 a month](https://grok.com/pricing) or higher, and [team seats start at $30 too](https://docs.grok.com/build/agents-window/account/teams/pricing). That covers Grok and Composer models. Claude and other outside models are [billed at API prices from the first request](https://docs.grok.com/build/agents-window/models-and-pricing), so budget for that if Claude is what you use.

## Capy

[Capy](https://capy.ai/pricing) runs each cloud thread on [its own Linux VM](https://docs.capy.ai/machines) with models from several companies. You pay per organization, not per seat: $20, $100, or $200 a month, with some machine time, code review, and model usage included. The Free plan runs agents on your own computer.

You can [connect a Claude, Codex, GitHub Copilot, or SuperGrok subscription](https://docs.capy.ai/models-and-pricing#subscriptions) or your own API keys, with no markup. Cloud machine time still counts against your plan. Paid plans can run the sandboxes [on your own servers](https://docs.capy.ai/docks).

It [only works with GitHub.com](https://docs.capy.ai/integrations/github). No GitLab, Bitbucket, or GitHub Enterprise Server.

## OpenHands

[OpenHands](https://github.com/OpenHands/OpenHands) is MIT licensed and runs on your laptop or a server. It has its own agent and also runs [Claude Code, Codex, and others](https://docs.openhands.dev/openhands/usage/agent-canvas/acp-agents). Bring a model key, or use the Claude Code or Codex login already on that machine. Run it in Docker, because the plain install gives the agent your whole filesystem.

The catch for teams is that the free version has one shared identity. Separate users, roles, and SSO come with the [Teams plan](https://openhands.dev/pricing), which is still self-hosted and costs $500 a month for 10 people, then $50 for each extra person. There's also a hosted [OpenHands Cloud](https://docs.openhands.dev/openhands/usage/cloud/openhands-cloud), but the pricing page doesn't list a price for it.

## Vespin

A Slack-style workspace and [decision inbox](/docs/inbox) with a Chief of Staff bot that delegates your work to a team of agents. It runs Claude Code, Codex, Antigravity, and Grok Build in cloud sandboxes or on your own machines. [Apache-2.0](https://github.com/ReviewStage/vespin).

You bring your own Claude, ChatGPT, or Google AI plan, or an API key. Grok Build needs an API key. The hosted version is free for now. Your team shares one workspace, and you can set up [managers](/docs/managers), long-lived agents that each own an area of the codebase and hand work to other agents.

Vespin is the wrong pick if you use GitLab or Bitbucket, or if you want model usage included in the price. Our cloud sandboxes are Linux only, so iOS builds need your own Mac. If you only run one agent at a time, Claude Code on the web or Codex cloud is simpler.

## Try two on the same issue

Pick a small issue from your own repository, give it to two of these, and compare the pull requests. That will tell you more than this page. If you'd rather run agents on your laptop, see [the best tools to run multiple coding agents in parallel](run-coding-agents-in-parallel.md).
