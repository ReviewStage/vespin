---
title: Vespin vs. Claude Code
description: Vespin runs Claude Code. Use Claude Code directly for solo work, or in Vespin to share agents with a team and run other vendors' agents too.
published: 2026-12-29
updated: 2026-12-29
related: [run-claude-code-in-the-cloud, run-coding-agents-in-parallel, how-the-vespin-inbox-works]
faq:
  - q: Is Vespin a replacement for Claude Code?
    a: No. Vespin starts Claude Code for you, in a cloud sandbox or on your own machine. You can keep using `claude` in your terminal on the same repositories.
  - q: Do I pay for both?
    a: "The hosted version of Vespin is free for now. You pay Anthropic for Claude Code, through a Claude plan or an API key. Agents in Vespin count toward the same plan limits as your own sessions, and you can [cap how much of a plan they use](/docs/usage#cap-a-plan)."
  - q: Can Claude Code run several agents without Vespin?
    a: Yes. Agent view runs several sessions on your machine, and Projects runs parallel cloud sessions from one conversation. On December 29, 2026, agent view was in research preview and Projects was in public beta.
  - q: Will my CLAUDE.md and skills work in Vespin?
    a: "Yes, if they're in the repository. Agents read its `CLAUDE.md` or `AGENTS.md`, and skills from `.claude/skills/` or `.agents/skills/`. Settings that exist only on your laptop don't reach a cloud agent. See [Move to Vespin](/docs/move-to-vespin)."
---

Vespin runs Claude Code. It doesn't replace it. If you work alone, on one or two tasks at a time, and only use Claude, use Claude Code directly. Use Vespin if you run Codex or Antigravity too, or if your team needs to see and answer each other's agents.

We build Vespin. We checked everything here about Claude Code against Anthropic's docs on December 29, 2026.

[Claude Code](https://code.claude.com/docs/en/overview) is Anthropic's coding agent. It runs in your terminal, your editor, a desktop app, or [Anthropic's cloud](https://code.claude.com/docs/en/claude-code-on-the-web).

[Vespin](https://github.com/ReviewStage/vespin) is an open-source, Slack-style workspace with a decision inbox. You message an agent called your Chief of Staff, and it hands the work to coding agents: Claude Code, Codex, Antigravity, or Grok Build.

## Side by side

| | Claude Code | Vespin |
| --- | --- | --- |
| Agents | Claude Code | Claude Code, Codex, Antigravity, Grok Build |
| Apps | Terminal, VS Code, JetBrains, desktop, web, iOS, Android | Mac (Apple silicon), web, iOS beta, command line |
| Runs on | Your machine, Anthropic's cloud, or [your company's servers](https://code.claude.com/docs/en/self-hosted-environments) (beta, Team and Enterprise) | A cloud sandbox per agent, or your Mac or Linux server |
| Default cloud machine | [About 4 vCPUs, 16 GB](https://code.claude.com/docs/en/cloud-environments#resource-limits) | [4 vCPUs, 8 GB](/docs/cloud-environment#the-sandbox) |
| Coordinates many tasks | [Projects](https://code.claude.com/docs/en/claude-projects) (beta), one user each | Your Chief of Staff, plus managers you can share |
| Asks you questions | In the session, or in a project's overview | In one inbox for every task |
| Repositories in a cloud session | The ones you pick | All the ones your workspace connects |
| Team access | Read-only session links, and Claude in Slack on Team and Enterprise | Teammates can open and message each other's agents |
| Price | [Claude plan](https://claude.com/pricing) from $20 a month, billed monthly, or API usage | Free for now, plus your own model plan or API key |
| License | Proprietary | Apache-2.0 |

## When Claude Code is better on its own

For one task at a time, `claude` in a terminal is one install and one sign-in. Vespin adds another account and a GitHub connection. If you like to watch each step and correct it as it happens, stay in the terminal. If you live in VS Code or JetBrains, Claude Code has extensions for both and Vespin has none.

Its cloud is also more locked down. Claude Code on the web [limits network access by default and keeps Git credentials outside the sandbox](https://code.claude.com/docs/en/claude-code-on-the-web#security-and-isolation). A Vespin sandbox has open internet access, and [your GitHub token and model credentials are inside it](how-vespin-isolates-coding-agents.md#credentials).

You can run agents in parallel without us too. [Agent view](https://code.claude.com/docs/en/agent-view) lists the sessions on your machine and shows which ones need you. [Projects](https://code.claude.com/docs/en/claude-projects) starts cloud sessions from one conversation, remembers what you ask it to, and shows which pull requests are ready. [Remote Control](https://code.claude.com/docs/en/remote-control) puts a local session on your phone. If you work alone and only use Claude, try those first.

## What Vespin adds

### Managers

A [manager](/docs/managers) is a long-lived agent that owns an area, like infra or releases. It starts coding agents, follows their work, and keeps its own memory. A Claude Code project does much of this, but [it belongs to one user and can't be shared](https://code.claude.com/docs/en/claude-projects#limitations). You can share a manager with your whole team, and it can start agents from different vendors.

### One inbox

Agents post to your [inbox](how-the-vespin-inbox-works.md) when they need a decision, a manual step, or a review. You answer there and the agent continues. Anyone in the workspace can answer, so a question doesn't wait on the person who started the work.

### Every repository, and your Mac

Each cloud agent gets a checkout of every repository your workspace connects. It can change an API and its client together and open a pull request in each. Claude Code on the web [can use several repositories too](https://code.claude.com/docs/en/web-quickstart), but you pick them for each session.

A cloud agent can also run commands on a Mac you connect, for example to build with Xcode. It asks you before each command unless you change that setting. Or you can [run the whole agent on your own machine](/docs/machines).

### Working on each other's agents

A teammate can read your agent's transcript, message it, or fork it and continue on their own plan. If they message your agent, [it runs on your plan and uses your connected accounts](/docs/handoff).

Claude Code has [session links](https://code.claude.com/docs/en/share-sessions), which are read-only. On Team and Enterprise plans, [Claude Tag](https://claude.com/docs/claude-tag/overview) lets a Slack channel work with Claude together. If your team only uses Claude and already works in Slack, look at that first.

### An iPhone app

Vespin's iOS app is in beta [on TestFlight](https://testflight.apple.com/join/GFCeHZ9K). Anthropic's Claude app is on the App Store and Google Play. On Android, Vespin only runs in the browser.

## Cost

Claude Code comes with [Claude's paid plans](https://claude.com/pricing): Pro is $20 a month, Max is $100, and Ultra is $200. Team seats are $25 or $125 a month. Those are the monthly-billing prices on December 29, 2026. Pro and Team cost less if you pay yearly. Cloud sessions [cost nothing extra](https://code.claude.com/docs/en/claude-code-on-the-web), but they count toward your plan's limits.

The hosted version of Vespin is free for now, and we don't bill for model usage. It doesn't get you more Claude, though. Ten agents on one plan hit its limits about ten times as fast, in Vespin or anywhere else.

## Try it on one task

Keep `claude` in your terminal and give Vespin one task you'd normally leave running. Sign in at [vespin.dev/app](https://vespin.dev/app), connect GitHub and your Claude plan, and message your Chief of Staff.
