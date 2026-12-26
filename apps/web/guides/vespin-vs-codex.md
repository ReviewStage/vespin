---
title: Vespin vs Codex
description: Codex is OpenAI's coding agent, in its open-source CLI, your IDE, the ChatGPT desktop app, and OpenAI's cloud. Vespin runs Codex, and Claude Code beside it, for a team, in the cloud or on your machines. Here's how they differ and when you need both.
published: 2026-11-30
updated: 2026-11-30
related: [run-codex-in-the-cloud, run-coding-agents-in-parallel, where-vespin-agents-run]
faq:
  - q: Does Vespin replace Codex?
    a: No. Vespin runs the open-source Codex CLI itself, signed in with your ChatGPT plan or an OpenAI API key, so your `AGENTS.md` and skills in the repository work the same. Vespin adds the workspace around it.
  - q: Can I run Codex in the cloud with an API key?
    a: "Not in OpenAI's cloud: its [pricing page](https://learn.chatgpt.com/docs/pricing) says an API key gets no cloud-based features, though it works in the CLI and IDE. In Vespin, a Codex agent can run in the cloud on an API key."
  - q: Does a cloud task use the same limits as Codex on my laptop?
    a: "In OpenAI's cloud, yes: [local messages and cloud chats share your plan's usage allowance](https://learn.chatgpt.com/docs/pricing). In Vespin, an agent on your ChatGPT plan counts toward the same allowance."
  - q: My code is on GitLab. Which one works?
    a: "Codex's cloud can check out repositories from a connected [GitHub or GitLab](https://learn.chatgpt.com/docs/cloud) account, and the CLI works with any local repository. Vespin works only with GitHub."
---

Codex is OpenAI's coding agent. It runs in its open-source CLI, in VS Code, JetBrains, and Xcode, in the ChatGPT desktop app, and in OpenAI's cloud, on a ChatGPT plan or, outside the cloud, an OpenAI API key. Vespin doesn't replace it: Vespin runs the Codex CLI, and Anthropic's Claude Code beside it, in a cloud sandbox for each agent or on your own machines, and gives a team one workspace and inbox around them. If you work alone with Codex only and pay for ChatGPT, OpenAI's own apps already cover parallel and cloud work. Vespin is for when you want Claude Code beside it, an API key in the cloud, or agents a whole team can see and pick up.

We build Vespin, so we have a stake in this. We checked every OpenAI fact below on its own pages on November 30, 2026, and we link each one.

## At a glance

| | Codex | Vespin |
| --- | --- | --- |
| What it is | A coding agent | A workspace that runs coding agents |
| Where it runs | [CLI](https://learn.chatgpt.com/docs/cli), [IDE extension](https://learn.chatgpt.com/docs/ide), [ChatGPT desktop app](https://learn.chatgpt.com/docs/app), and [OpenAI's cloud](https://learn.chatgpt.com/docs/cloud), a workspace per task | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add; opened from a Mac app or a web app |
| Agents | Codex | Codex, Claude Code |
| Model billing | [A ChatGPT plan, with credits to extend it, or an API key](https://learn.chatgpt.com/docs/pricing) outside the cloud | Your ChatGPT or Claude plan, or an OpenAI or Anthropic API key |
| Price | [Plus at $20 a month](https://learn.chatgpt.com/docs/pricing) for the CLI, IDE, web, and cloud integrations; Free and Go get the desktop app | Free app. $10 of cloud usage a month included per workspace; usage past that needs billing set up |
| Start work from | Any of its surfaces, ChatGPT on your phone, [scheduled tasks](https://learn.chatgpt.com/docs/automations), Slack, and [`codex exec`](https://learn.chatgpt.com/docs/cli) in scripts and CI | Mac app, web app, Slack, and automations on a schedule or a GitHub or Sentry event |
| Code review on GitHub | [Automatic code review](https://learn.chatgpt.com/docs/pricing) on Plus and up | With Vespin's GitHub App, agents hear about failed checks and review comments on their own pull requests |
| Git hosts for cloud work | [GitHub or GitLab](https://learn.chatgpt.com/docs/cloud) | GitHub |
| Source | The [CLI](https://github.com/openai/codex) is open source; the apps and cloud are hosted | Open source, Apache-2.0 |

## The agent and the workspace

Codex is the agent: it reads your repository, edits files, runs commands, and opens pull requests. Vespin runs the same Codex CLI, so your repository's `AGENTS.md` and skills don't change when an agent runs in Vespin.

What Vespin adds sits around the agent. A task holds its agents, sub-tasks, and pull requests. When an agent needs a decision, an answer, a to-do done by hand, or a review, it posts a thread to your inbox, so you answer the ones waiting on you rather than checking each chat. A Manager, a long-lived agent you hand work to, starts and follows agents for you, and Memory keeps a workspace's settled facts for every later agent.

## One agent or two

Codex runs OpenAI's models. Vespin runs Codex and Claude Code, each on its own vendor's plan or key, so a Codex agent and a Claude Code agent can work on the same task, or one can review the other's pull request. If you never use Claude Code, this difference doesn't matter to you.

## Paying for it

On Plus and up, Codex works in the CLI, the IDE, the web, and [on iOS](https://learn.chatgpt.com/docs/pricing), and cloud tasks come out of the same allowance as local work. Free and Go get Codex in the desktop app. An API key works in the CLI and IDE at [API prices](https://learn.chatgpt.com/docs/pricing) but gets no cloud features.

In the cloud, Vespin runs Codex on the ChatGPT plan, Business plans included, or the OpenAI API key you connect. On your own machine, it uses Codex as signed in there. You can add several plans and keys, and a turn starts on the first one with room. The app is free, and so are agents on your own machines. Cloud agents run in sandboxes, and each workspace gets $10 of cloud usage a month, and usage past that needs billing set up.

## Where the work runs

Locally, Codex runs in its [sandbox with approvals](https://learn.chatgpt.com/docs/agent-approvals-security) on your machine, from the terminal, your editor, or the desktop app. In the cloud, it gives [each task its own workspace](https://learn.chatgpt.com/docs/cloud), set up from an environment with an install script, variables, secrets, and network settings, and keeps working while your computer is asleep.

Vespin gives each cloud agent its own sandbox with a checkout of your repository, set up from your workspace's cloud environment. A sandbox stops after 5 idle minutes and picks up where it left off, and we delete it after 7 days unused. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or a Linux server you add, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Teams

Codex's Business and Enterprise plans add [admin controls](https://learn.chatgpt.com/docs/administration), and a published cloud environment can be shared with your ChatGPT workspace.

In Vespin, the workspace is shared by default. Teammates see each other's agents, can message them, and can fork one to carry on with their own plan. A Slack bot starts agents from a mention, and automations start them on a schedule or a GitHub or Sentry event.

## When Codex alone is the better choice

- You use only Codex and already pay for ChatGPT.
- You want it inside your editor or Xcode, or from ChatGPT on your phone.
- Your repositories are on GitLab.
- You want no extra account or bill.

## When Vespin is the better choice

- You want Codex and Claude Code on the same work.
- You want to run Codex in the cloud on an API key.
- Some agents need a Linux server of your own.
- Your team wants one inbox and shared agents anyone can pick up, and you want the code to be open source.
