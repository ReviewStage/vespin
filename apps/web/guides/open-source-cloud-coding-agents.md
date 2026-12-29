---
title: Open-source cloud coding agents
description: Seven open-source tools that run coding agents off your laptop, with each one's license, where its agents run, and what you have to host.
published: 2026-12-29
updated: 2026-12-29
related: [run-coding-agents-in-parallel, run-claude-code-in-the-cloud, run-codex-in-the-cloud]
faq:
  - q: Which of these can I self-host?
    a: "OpenHands, Orca, Paseo, Roomote, and Open-Inspect all publish guides for running them on your own machines or cloud accounts. Robin has an installation guide too, but it needs LangSmith's Managed Deep Agents. Vespin's code is Apache-2.0 and its agents can run on your machines, but we don't have a guide for hosting the service itself."
  - q: Can I use my Claude or ChatGPT plan?
    a: "Yes, with most of them. Vespin, Orca, and Paseo run Claude Code and Codex on your own logins. Self-hosted OpenHands reuses whatever login is already on the machine. Open-Inspect connects Claude and ChatGPT accounts, and Roomote connects ChatGPT. Check your plan's terms before sharing one login across a team."
  - q: Does open source mean my code stays on my servers?
    a: No. The license covers the tool. Your code still goes to whichever model provider you pick, and to the sandbox provider if you use a hosted one. To keep it all in-house, you need to host the tool, the sandboxes, and the model.
  - q: Are they free?
    a: The code is. You still pay for the model, and for the servers or sandboxes if you host them. OpenHands also sells a Teams plan, and Paseo sells a Pro plan for its hosted Hub.
---

OpenHands, Orca, Paseo, Roomote, Open-Inspect, Robin, and Vespin are all open source (MIT or Apache-2.0), and all seven run coding agents off your laptop. The real difference is what you have to host.

We build Vespin, so we're biased. Everything below comes from each project's repo and docs as of December 29, 2026.

## Comparison

| Tool | License | Agents | Where agents run | What you host |
| --- | --- | --- | --- | --- |
| [OpenHands](https://github.com/OpenHands/OpenHands) | MIT | OpenHands, Claude Code, Codex, Gemini, Pi, OpenCode | Your machine, Docker, a VM, or OpenHands Cloud | The app and agent server, unless you use its cloud |
| [Orca](https://github.com/stablyai/orca) | MIT | Claude Code, Codex, other CLI agents | Your computer, an SSH host, or a VM in your cloud account | The machines |
| [Paseo](https://github.com/getpaseo/paseo) | Apache-2.0 | Claude Code, Codex, Copilot, OpenCode, Antigravity, more | Any machine running its daemon | The machines |
| [Roomote](https://github.com/RooCodeInc/Roomote) | Apache-2.0 | OpenCode, on the model you pick | Docker, or a hosted sandbox such as Modal, E2B, or Daytona | The app and its databases |
| [Open-Inspect](https://github.com/open-inspect/background-agents) | MIT | OpenCode, Claude Agent, Codex | A sandbox provider such as Modal, Daytona, or E2B | The control plane, web app, and sandbox account |
| [Robin](https://github.com/langchain-ai/open-swe) (`open-swe` repo) | MIT, except vendored code | Its own, built on Deep Agents | LangSmith sandboxes by default | A LangGraph deployment |
| [Vespin](https://github.com/ReviewStage/vespin) | Apache-2.0 | Claude Code, Codex, Antigravity, Grok Build | Vespin's cloud sandboxes, your Mac, or your Linux server | Nothing, or the machines |

The license covers the tool, not always the agent inside it. Vespin uses Anthropic's Claude Agent SDK, for example, which is [proprietary](https://github.com/ReviewStage/vespin#license).

## Run agents on machines you already have

Orca is a desktop app with four [ways to run](https://orca.dev/docs/ways-to-run): local, over SSH, on a remote Orca server, or in a cloud VM per workspace. Agents on an SSH host or a server keep going when your laptop sleeps. Orca doesn't sell hosting. The VM option is under Experimental in its settings, and you set up a recipe that starts VMs in your own cloud account. Remote servers are [in beta](https://orca.dev/docs/remote-servers).

Paseo runs a daemon on each machine, and you connect from desktop, web, phone, or the CLI. Put the daemon on a VM and it's a cloud agent. Tasks can each get a git worktree, which keeps their edits apart but isn't a sandbox. [Paseo Hub](https://paseo.sh/docs/hub) starts agents from GitHub, Linear, Slack, or a schedule. Hub is [Apache-2.0](https://github.com/getpaseo/hub) too, and you can host it or use theirs.

Pick one of these if you already have a dev box or a spare Mac mini and don't mind keeping it patched and online.

## Host the whole thing

OpenHands runs its own agent or third-party ones like Claude Code and Codex. By default it runs on your machine with full access to your files. You can put it in Docker, give [each conversation its own container](https://github.com/OpenHands/OpenHands#option-3-with-multiple-docker-sandboxes), or follow its [VM guide](https://github.com/OpenHands/OpenHands/blob/main/docs/SELF_HOSTING.md). The free version has a single user or a shared identity. Separate users, roles, and SSO start with the [Teams plan](https://www.openhands.dev/pricing), at $500 a month for 10 users.

Roomote takes a task from Slack, Teams, Discord, Telegram, or its web app and opens a pull request. Each task gets its own sandbox. It [installs on a Linux server](https://docs.roomote.dev/self-hosting) with one script, and has templates for Railway and Render. The docs recommend at least 4 CPUs and 8 GB of RAM if tasks run on the same box. It works with GitHub, GitLab, Gitea, Azure DevOps, and Bitbucket. It runs OpenCode under the hood, so you choose the model but don't get the Claude Code or Codex harness.

Open-Inspect is built for a single team. You start sessions from the web, Slack, GitHub, Linear, or a webhook, and multiple people can share a session. [Setup](https://github.com/open-inspect/background-agents/blob/main/docs/GETTING_STARTED.md) uses Terraform and accounts with Cloudflare and a sandbox provider. There's an [AWS version](https://github.com/open-inspect/background-agents/blob/main/docs/AWS_BRING_UP.md) of the control plane as well. It assumes everyone in the deployment trusts each other, so it isn't multi-tenant.

Robin (formerly Open SWE) is LangChain's coding agent. It writes code, reviews pull requests, and watches CI. As published, it requires [Managed Deep Agents](https://docs.langchain.com/langsmith/python/managed-deep-agents-overview), and its web UI is a page in LangSmith. The README notes it is under active development with breaking changes, isn't accepting issues or external contributions, and recommends forking if you want to adapt it to your own runtime.

## Use a hosted service with open code

Vespin is a Slack-style workspace and decision inbox for coding agents (macOS, [web](https://vespin.dev/app), and iOS). You message your Chief of Staff, and it delegates the work to other agents. When an agent needs a decision or a review, it posts to your inbox.

Each cloud agent runs in its own sandbox that we manage. You bring your own Claude, ChatGPT, or Google AI subscription or API key. Vespin is free and we don't mark up model usage. You can also connect [your own Mac or Linux server](https://vespin.dev/docs/machines) and run agents there.

The trade-off is the control plane: tasks and transcripts live in our hosted service even when the agent runs on your machine. The code is Apache-2.0 so you can read or fork it, but we haven't written a self-hosting guide yet. If nothing can leave your network, pick one of the self-hosted tools above.

## What to check before you pick

Where the agent actually runs matters more than the UI. A git worktree stops two agents from editing the same files, but both can still read everything else that OS user can access. A container or VM per task isolates them.

Check how GitHub tokens are scoped. Any agent that pushes code has access to a token, so restrict the GitHub App to the repos it needs and protect your default branch.

Count the upkeep. A free tool on your own server still needs updates, backups, and someone to fix it when it breaks. If you only run one agent at a time, [Claude Code on the web](run-claude-code-in-the-cloud.md#claude-code-on-the-web) or [Codex cloud](run-codex-in-the-cloud.md#codex-cloud-from-chatgpt) is less work, even though neither is open source.
