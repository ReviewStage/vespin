---
title: Background coding agents, explained and compared
description: What a background coding agent is, how it works, and how ten options compare on agents, code hosts, self-hosting, and price.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Is a background coding agent the same as a cloud coding agent?
    a: Usually. Background means you hand over a task and don't watch each step. Cloud means it runs on someone else's machine. An agent on a server in your office is a background agent with no cloud.
  - q: Does a background agent keep running when I close my laptop?
    a: In a hosted sandbox or on a server that stays on, yes. An agent on your laptop stops when the laptop sleeps.
  - q: Can a background coding agent merge its own pull request?
    a: Some can. GitHub's Copilot cloud agent [can't approve or merge a pull request](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations). Capy [asks first by default](https://docs.capy.ai/faq). To stop any agent from merging unreviewed code, protect your default branch and require a review.
  - q: What happened to Cursor's background agents?
    a: They're now [Grok Build's cloud agents](https://docs.grok.com/build/agents-window/cloud-agent). Cursor called them Background Agents, then Cloud Agents, and Cursor itself is now Grok Build.
  - q: Can I still use Jules?
    a: No. Google made Jules read-only after November 11, 2026, and [shuts it down on December 31, 2026](https://jules.google/docs/changelog/2026-10-29/). Google names Antigravity's Remote Agents as the [closest replacement for the Jules web app](https://antigravity.google/docs/migration/jules/).
---

A background coding agent takes a task, works in its own copy of your repo, and comes back with a pull request or a question. You review the result instead of watching it type.

We build Vespin, one of the ten tools compared here. Facts about the other nine link to their own pages.

## How it works

You write a prompt, assign an issue, or mention the agent in Slack. It starts a sandbox, clones the repo, runs your setup script, and gets to work. When it's done, it pushes a branch and opens a pull request. Your review comments and failed checks go back to the agent, and it pushes fixes to the same branch.

The setup script matters most. An agent that can't install your dependencies can't run your tests, so you end up testing its code by hand. Get that script working before you hand over anything real.

## Cloud sandbox or your own machine

A cloud sandbox keeps running with your laptop closed, and ten agents can work at once without touching each other's files. The catch is that your code, and any secret you add, sits on someone else's machine.

Check what the sandbox can reach, too. Agents read issues, web pages, and packages written by strangers, and a malicious instruction in one of them can tell the agent to send your code somewhere. The defaults differ:

| Tool | Network access by default |
| --- | --- |
| Claude Code in the cloud | [Limited](https://code.claude.com/docs/en/cloud-environments#access-levels) to package registries and other listed hosts |
| GitHub Copilot | [Behind a firewall](https://docs.github.com/en/copilot/how-tos/copilot-on-github/customize-copilot/customize-the-firewall) with an allowlist |
| Grok Build | [Open](https://docs.grok.com/build/agents-window/cloud-agent/security-network), and you can set an allowlist |
| Vespin | [Open](https://vespin.dev/docs/cloud-environment), with no allowlist |

Your own machine can reach a private database, a GPU, or Xcode. You also have to keep it awake and patched.

Self-hosted rarely means nothing leaves your network. [Grok Build](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted) and [Devin Outposts](https://docs.devin.ai/cloud/outposts/overview) run commands on your machine, but the planning and model calls stay in their cloud. Claude Code's [self-hosted environments](https://code.claude.com/docs/en/self-hosted-environments) still send session content to Anthropic.

## Review the pull request like any other

Protect your default branch and require a review. Telling an agent in a prompt not to push to `main` is just a suggestion; a branch rule actually stops it.

Ask for test output in the pull request, or a screenshot if the change is visual. Keep each task to one change, so a bad one is cheap to close.

Copilot adds its own limits. Its cloud agent [can push to only one branch](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/risks-and-mitigations), and GitHub Actions workflows don't run on its code until someone with write access approves them, unless you change that setting.

## Somebody has to answer the questions

Whenever we ran more than three agents at a time, we got burnt out just trying to keep up. Every chat looked the same in the sidebar, and one of them was always stuck waiting on us.

Tools handle this with notifications, Slack threads, or a list of sessions. Vespin has a [decision inbox](https://vespin.dev/docs/inbox): an agent posts a question, you pick an answer, and it keeps going.

A better prompt also means fewer questions. "Fix the flaky login test, don't touch the login code, and stop if the bug is in the app" beats "look at the login test".

Start with work you can check: a bug you can reproduce, a failing test, a dependency upgrade, the same small edit in 40 files. If you'd be making design decisions as you go, do it in your editor. A background agent will pick a design for you, and you'll find out at review.

## The options side by side

| Tool | Agents it runs | Code hosts | On your own machines | Price |
| --- | --- | --- | --- | --- |
| [Claude Code in the cloud](https://code.claude.com/docs/en/claude-code-on-the-web) | Claude Code | GitHub | [Beta on Team and Enterprise](https://code.claude.com/docs/en/self-hosted-environments) | [Claude plan](https://claude.com/pricing), from $20/mo |
| [Codex Cloud](https://learn.chatgpt.com/docs/cloud) | Codex | GitHub, GitLab | Codex CLI, outside Codex Cloud | [ChatGPT Plus or higher](https://learn.chatgpt.com/docs/pricing), from $20/mo |
| [GitHub Copilot](https://docs.github.com/en/copilot/concepts/agents/cloud-agent/about-cloud-agent) | Copilot; [Claude and Codex in preview](https://docs.github.com/en/copilot/concepts/agents/about-third-party-agents) | GitHub | Self-hosted Actions runners | [Pro](https://github.com/features/copilot/plans), $10/mo; [sandbox time is metered](https://docs.github.com/en/billing/concepts/product-billing/cloud-and-local-sandboxes) |
| [Grok Build](https://docs.grok.com/build/agents-window/cloud-agent) | Grok Build | GitHub, GitLab, Bitbucket, Azure DevOps | [Yes](https://docs.grok.com/build/agents-window/cloud-agent/self-hosted) | [Premium](https://grok.com/pricing), $30/mo |
| [Devin](https://devin.ai/pricing) | Devin | GitHub, GitLab, Bitbucket | [Outposts](https://docs.devin.ai/cloud/outposts/overview) | Pro $20/mo; Teams $80/mo for up to 100 people, plus usage past its credits |
| [Antigravity Remote Agents](https://antigravity.google/docs/remote-agents/) | Antigravity | GitHub, on personal accounts | Antigravity's local app and CLI | [Free tier](https://antigravity.google/pricing/); Pro $19.99/mo |
| [Warp](https://docs.warp.dev/platform/) | [Warp Agent, Claude Code, Codex, Pi](https://docs.warp.dev/factories/harnesses/) | [GitHub, GitLab, Bitbucket, Azure DevOps](https://docs.warp.dev/platform/integrations/) | [Enterprise](https://docs.warp.dev/factories/self-hosting/) | [Free tier](https://www.warp.dev/pricing); Build $20/mo; Factories billed by agent hour |
| [Capy](https://docs.capy.ai/welcome) | Capy, on models from several vendors | [GitHub.com](https://docs.capy.ai/integrations/github) | [Your computer](https://docs.capy.ai/dock), or [Org Docks](https://docs.capy.ai/docks) on paid plans | [Free on your computer](https://capy.ai/pricing); cloud plans from $20/mo per organization |
| [Replicas](https://docs.replicas.dev) | Claude Code, Codex, Grok Build, Gemini, OpenCode, more | GitHub, [GitLab](https://docs.replicas.dev/features/gitlab) | [Your cloud, on Enterprise](https://replicas.dev/pricing) | $50/mo with $50 of usage; model billed separately |
| [Vespin](https://vespin.dev/docs) | Claude Code, Codex, Antigravity, Grok Build | GitHub | [Mac or Linux](https://vespin.dev/docs/machines) | Free for now; model billed by its provider |

We checked these on December 29, 2026. Prices are in US dollars, billed monthly, before tax. Most plans cap usage or charge for it, so heavy use costs more than the price shown.

## Which one to pick

Already paying for Claude or ChatGPT and only using that agent? Start with its own cloud. Claude Code has [no separate charge for the VM](https://code.claude.com/docs/en/claude-code-on-the-web), and Codex Cloud [shares your ChatGPT plan's allowance](https://learn.chatgpt.com/docs/pricing).

For work that lives in GitHub issues, try Copilot. You assign it an issue and it opens a pull request.

Code outside GitHub rules out Copilot, Capy, and Vespin, and Claude Code's hosted sessions [can't push back to other hosts](https://code.claude.com/docs/en/claude-code-on-the-web#limitations). Grok Build, Devin, and Warp cover the most code hosts. Codex Cloud and Replicas support GitLab.

To run Claude Code and Codex in one place, look at Warp, Replicas, and Vespin. Copilot runs both in preview, and Capy runs its own agent on models you pick.

When commands have to run on your own hardware, look at Grok Build, Devin Outposts, Capy's Org Docks, and Vespin. Claude Code's self-hosted option is in beta for Team and Enterprise.

Watch how each tool bills if a big team will only use it lightly. Devin Teams and Capy charge per organization. Replicas charges for workspace time. Claude, ChatGPT, and Grok team plans charge per seat.

Before committing, give two finalists the same three tasks from your backlog. Count how many pull requests you merge and how long each takes to review.

## Where Vespin fits

Vespin is a Slack-style workspace and decision inbox (macOS, web, iOS) with a Chief of Staff bot that delegates your work to a team of agents. It runs Claude Code, Codex, Antigravity, and Grok Build, each in its own cloud sandbox or on a Mac or Linux server you add. Apache-2.0.

You bring your own Claude, ChatGPT, or Google AI plan, or an API key (Grok Build requires a key). The hosted version is free for now.

Don't pick us if your code is on GitLab or Bitbucket, if you need to lock down what a cloud sandbox can reach, or if you want one bill that includes the model. If you only run one agent at a time, its vendor's own cloud is simpler.

For local apps, see [the best tools to run multiple coding agents in parallel](run-coding-agents-in-parallel.md). For setup steps, see the guides for [Claude Code](run-claude-code-in-the-cloud.md) and [Codex](run-codex-in-the-cloud.md).
