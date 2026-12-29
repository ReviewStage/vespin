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
    a: "Often. Vespin, Orca, and Paseo run Claude Code and Codex on your own logins. Self-hosted OpenHands reuses a login on the machine it runs on. Open-Inspect connects Claude and ChatGPT accounts, and Roomote connects ChatGPT. Check your plan's terms before you share one login across a team."
  - q: Does open source mean my code stays on my servers?
    a: No. The license covers the tool. Your code still goes to whichever model provider you pick, and to the sandbox provider if you use a hosted one. To keep it all in-house, you need to host the tool, the sandboxes, and the model.
  - q: Are they free?
    a: The code is. You pay for the model, and for the server or sandboxes if you host them. OpenHands also sells a Teams plan, and Paseo sells a Pro plan for its hosted Hub.
---

OpenHands, Orca, Paseo, Roomote, Open-Inspect, Robin, and Vespin are all open source, and all of them can run coding agents on a machine that isn't your laptop. The licenses are MIT or Apache-2.0. The bigger difference is what you have to host.

We build Vespin, so we have a stake in this. We read each project's repository and docs on December 29, 2026.

## The tools side by side

| Tool | License | Agents | Where agents run | What you host |
| --- | --- | --- | --- | --- |
| [OpenHands](https://github.com/OpenHands/OpenHands) | MIT | OpenHands, Claude Code, Codex, Gemini, Pi, OpenCode | Your machine, Docker, a VM, or OpenHands Cloud | The app and agent server, unless you use its cloud |
| [Orca](https://github.com/stablyai/orca) | MIT | Claude Code, Codex, other CLI agents | Your computer, an SSH host, or a VM in your cloud account | The machines |
| [Paseo](https://github.com/getpaseo/paseo) | Apache-2.0 | Claude Code, Codex, Copilot, OpenCode, Antigravity, more | Any machine running its daemon | The machines |
| [Roomote](https://github.com/RooCodeInc/Roomote) | Apache-2.0 | OpenCode, on the model you pick | Docker, or a hosted sandbox such as Modal, E2B, or Daytona | The app and its databases |
| [Open-Inspect](https://github.com/open-inspect/background-agents) | MIT | OpenCode, Claude Agent, Codex | A sandbox provider such as Modal, Daytona, or E2B | The control plane, web app, and sandbox account |
| [Robin](https://github.com/langchain-ai/open-swe) (the `open-swe` repository) | MIT, except vendored code | Its own, built on Deep Agents | LangSmith sandboxes by default | A LangGraph deployment |
| [Vespin](https://github.com/ReviewStage/vespin) | Apache-2.0 | Claude Code, Codex, Antigravity, Grok Build | Vespin's cloud sandboxes, your Mac, or your Linux server | Nothing, or the machines |

The license covers the tool, not always the agent inside it. Vespin uses Anthropic's Claude Agent SDK, for example, which is [proprietary](https://github.com/ReviewStage/vespin#license).

## Run agents on machines you already have

Orca is a desktop app with four [ways to run](https://orca.dev/docs/ways-to-run): local, over SSH, on a remote Orca server, or in a cloud VM per workspace. Agents on an SSH host or a server keep going when your laptop sleeps. Orca doesn't sell hosting. The VM option is under Experimental in its settings, and you set up a recipe that starts VMs in your own cloud account. Remote servers are [in beta](https://orca.dev/docs/remote-servers).

Paseo runs a daemon on each machine, and you connect from desktop, web, phone, or the command line. Put the daemon on a VM and it's a cloud agent. Tasks can each get a git worktree, which keeps their edits apart but isn't a sandbox. [Paseo Hub](https://paseo.sh/docs/hub) starts agents from GitHub, Linear, Slack, or a schedule. Hub is [Apache-2.0](https://github.com/getpaseo/hub) too, and you can host it or use theirs.

Pick one of these if you already have a dev box or a spare Mac mini. You keep it patched and online.

## Host the whole thing

OpenHands is now a control center that runs its own agent or someone else's. By default it runs on your machine with full access to your files. You can put it in Docker, give [each conversation its own container](https://github.com/OpenHands/OpenHands#option-3-with-multiple-docker-sandboxes), or follow its [VM guide](https://github.com/OpenHands/OpenHands/blob/main/docs/SELF_HOSTING.md). The free version has a single user or a shared identity. Separate users, roles, and SSO start with the [Teams plan](https://www.openhands.dev/pricing), at $500 a month for 10 users.

Roomote takes a task from Slack, Teams, Discord, Telegram, or its web app and opens a pull request. Each task gets its own sandbox. It [installs on a Linux server](https://docs.roomote.dev/self-hosting) with one script, and has templates for Railway and Render. Its docs suggest starting with 4 CPUs and 8 GB of RAM if tasks run on the same server. It works with GitHub, GitLab, Gitea, Azure DevOps, and Bitbucket. It runs OpenCode under the hood, so you choose the model but don't get the Claude Code or Codex harness.

Open-Inspect is a background agent for one company. You start sessions from the web, Slack, GitHub, Linear, or a webhook, and several people can work in the same one. [Setup](https://github.com/open-inspect/background-agents/blob/main/docs/GETTING_STARTED.md) uses Terraform and accounts with Cloudflare and a sandbox provider. There's an [AWS version](https://github.com/open-inspect/background-agents/blob/main/docs/AWS_BRING_UP.md) of the control plane as well. It's built for a single organization whose members trust each other, so don't offer it to outside customers.

Robin is LangChain's, and used to be called Open SWE. It writes code, reviews pull requests, and watches CI. It's the hardest one here to run without the vendor. As published, it needs [Managed Deep Agents](https://docs.langchain.com/langsmith/python/managed-deep-agents-overview), and its web UI is a page in LangSmith. The README warns of breaking changes and says the project isn't taking issues or outside contributions. Treat it as code to fork.

## Use a hosted service with open code

Vespin is a Slack-style workspace and decision inbox for coding agents. You tell your Chief of Staff what you want, and it hands the work to other agents. They post to your inbox when they need a decision or a review. There's a Mac app and a [web app](https://vespin.dev/app).

Each cloud agent gets its own sandbox, and we run those. You bring a Claude, ChatGPT, or Google AI plan, or an API key. Vespin is free, and we don't bill for model usage. You can also add [your own Mac or Linux server](https://vespin.dev/docs/machines) and run agents there.

The trade-off is the control plane. Tasks and transcripts live in our hosted service even when the agent runs on your machine. You can read and fork the code, but we haven't written a guide for hosting it. If nothing can leave your network, use one of the self-hosted tools above.

## Check these before you pick

Look at where the agent runs first. A worktree stops two agents from editing the same files, but both can still read everything else that user can. A container or VM per task limits that.

Then look at the credentials. An agent that can push code holds a GitHub token, or can use one. Limit the GitHub App to the repositories it needs and protect your default branch.

Last, price the upkeep. A free tool on your own server still needs updates, backups, and someone to fix it. If you only run one agent at a time, [Claude Code on the web](run-claude-code-in-the-cloud.md#claude-code-on-the-web) or [Codex cloud](run-codex-in-the-cloud.md#codex-cloud-from-chatgpt) is less work, though neither service is open source.
