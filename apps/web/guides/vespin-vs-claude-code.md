---
title: Vespin vs. Claude Code
description: Vespin runs Claude Code. Use Claude Code directly for solo work, or Vespin to share agents with a team and run Codex or Antigravity too.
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

Vespin runs Claude Code under the hood. If you work alone on one or two tasks at a time and only use Claude, use Claude Code directly. Use Vespin when you're running many agents in parallel, mixing in Codex or Antigravity, or working on a team that needs to see and answer each other's agents.

[Claude Code](https://code.claude.com/docs/en/overview) is Anthropic's coding agent. It runs in your terminal, VS Code, JetBrains, a desktop app, or [Anthropic's cloud](https://code.claude.com/docs/en/claude-code-on-the-web).

[Vespin](https://github.com/ReviewStage/vespin) is an open-source (Apache-2.0), Slack-style workspace and decision inbox. You message your Chief of Staff, and it delegates work to coding agents: Claude Code, Codex, Antigravity, or Grok Build.

We build Vespin, and we checked every detail about Claude Code here against Anthropic's docs on December 29, 2026.

## Side by side

| | Claude Code | Vespin |
| --- | --- | --- |
| Agents | Claude Code | Claude Code, Codex, Antigravity, Grok Build |
| Apps | Terminal, VS Code, JetBrains, desktop, web, iOS, Android | Mac (Apple silicon), web, iOS beta, CLI |
| Runs on | Your machine, Anthropic's cloud, or [your company's servers](https://code.claude.com/docs/en/self-hosted-environments) (beta, Team and Enterprise) | A cloud sandbox per agent, or your Mac or Linux server |
| Default cloud machine | [About 4 vCPUs, 16 GB](https://code.claude.com/docs/en/cloud-environments#resource-limits) | [4 vCPUs, 8 GB](/docs/cloud-environment#the-sandbox) |
| Coordinates many tasks | [Projects](https://code.claude.com/docs/en/claude-projects) (beta), one user each | Chief of Staff and shared managers |
| Asks you questions | In the session, or in a project's overview | One inbox across every task |
| Repositories in a cloud session | The ones you pick per session | Every repo your workspace connects |
| Team access | Read-only session links; Claude in Slack on Team and Enterprise | Teammates can open, read, and message each other's agents |
| Price | [Claude plan](https://claude.com/pricing) from $20/mo (monthly billing) or API usage | Free for now, plus your own model plan or API key |
| License | Proprietary | Apache-2.0 |

## When Claude Code is better on its own

For one task at a time, `claude` in a terminal is one install and one sign-in, while Vespin adds another account and a GitHub connection. If you like watching every step and steering in real time, stay in the terminal. If you work inside VS Code or JetBrains, Claude Code has extensions for both and Vespin doesn't.

Anthropic's cloud is also more locked down. Claude Code on the web [limits network access by default and keeps Git credentials outside the sandbox](https://code.claude.com/docs/en/claude-code-on-the-web#security-and-isolation). A Vespin sandbox has open internet access, and [your GitHub token and model credentials live inside it](how-vespin-isolates-coding-agents.md#credentials).

You can run parallel agents without Vespin, too. [Agent view](https://code.claude.com/docs/en/agent-view) tracks local sessions on your machine and flags which ones need input. [Projects](https://code.claude.com/docs/en/claude-projects) spawns cloud sessions from one thread, keeps context across them, and tracks pull requests. [Remote Control](https://code.claude.com/docs/en/remote-control) lets you steer a local session from your phone. If you work solo and only use Claude, try those first.

## What Vespin adds

### Shared managers

A [manager](/docs/managers) is a long-lived agent that owns an area like infra or releases. It spins up coding agents, follows their work, and keeps its own memory. Claude Code Projects does much of this, but [each project belongs to one user and can't be shared](https://code.claude.com/docs/en/claude-projects#limitations). In Vespin, your whole team can talk to the same manager, and it can delegate to Claude Code, Codex, Antigravity, or Grok Build.

### One decision inbox

When you're running ten agents at once, a list of identical chats breaks down. Agents post to your [inbox](how-the-vespin-inbox-works.md) only when they need a decision, a manual step, or a review. You answer there and the agent keeps going. Anyone in the workspace can answer, so an agent doesn't stall waiting for the person who started it.

### Every repo, and your Mac

Each cloud agent gets a checkout of every repository your workspace connects, so one agent can change an API and its client together and open a PR in each. Claude Code on the web [supports multiple repositories too](https://code.claude.com/docs/en/web-quickstart), but you pick them per session.

A cloud agent can also run commands on a Mac you connect, like an Xcode build. It asks before each command unless you change that setting, or you can [run the whole agent on your own machine](/docs/machines).

### Teammates can jump in

A teammate can read your agent's transcript, message it, or fork it onto their own plan. If they message your agent, [it keeps running on your plan and connected accounts](/docs/handoff).

Claude Code's [session links](https://code.claude.com/docs/en/share-sessions) are read-only. On Team and Enterprise plans, [Claude Tag](https://claude.com/docs/claude-tag/overview) lets a Slack channel work with Claude together. If your team only uses Claude and already lives in Slack, look at that first.

### Mobile

Vespin's iOS app is in beta [on TestFlight](https://testflight.apple.com/join/GFCeHZ9K). Anthropic's Claude app is on the App Store and Google Play. On Android, Vespin runs in the browser.

## Cost

Claude Code comes with [Claude's paid plans](https://claude.com/pricing): on December 29, 2026, monthly billing was $20/mo for Pro, $100/mo for Max, $200/mo for Ultra, and $25 or $125/mo per Team seat (Pro and Team cost less billed yearly). Cloud sessions [have no separate machine fee](https://code.claude.com/docs/en/claude-code-on-the-web), but they count toward your plan limits.

The hosted version of Vespin is free for now, and we don't bill for model usage. You bring your own Claude plan or API key, and Vespin doesn't stretch your quota: ten agents on one plan hit its limits about ten times as fast, here or anywhere else.

## Try it on one task

Keep `claude` in your terminal and hand Vespin one task you'd normally leave running in the background. Sign in at [vespin.dev/app](https://vespin.dev/app), connect GitHub and your Claude plan, and message your Chief of Staff.
