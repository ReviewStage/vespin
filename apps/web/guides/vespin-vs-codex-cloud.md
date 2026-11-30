---
title: Vespin vs Codex cloud
description: Codex cloud runs OpenAI's Codex from ChatGPT on your ChatGPT plan. Vespin runs Codex and Claude Code side by side, in the cloud or on your machines, for a team. Here's how they differ.
published: 2026-11-30
updated: 2026-11-30
related: [run-codex-in-the-cloud, vespin-vs-claude-code-on-the-web, run-coding-agents-in-parallel]
faq:
  - q: Does Vespin use Codex cloud?
    a: No. Vespin runs the open-source Codex CLI in its own sandboxes and signs it in with your ChatGPT plan or an OpenAI API key.
  - q: Can I run Codex in the cloud with an API key?
    a: "Not with Codex cloud: OpenAI's [pricing page](https://learn.chatgpt.com/docs/pricing) says an API key gets no cloud-based features. In Vespin, a Codex agent can run in the cloud on an API key."
  - q: Does a cloud task use the same limits as Codex on my laptop?
    a: "On Codex cloud, yes: [local messages and cloud chats share your plan's usage allowance](https://learn.chatgpt.com/docs/pricing). In Vespin, an agent on your ChatGPT plan counts toward the same allowance."
  - q: My code is on GitLab. Which one works?
    a: "Codex cloud can check out repositories from a connected [GitHub or GitLab](https://learn.chatgpt.com/docs/cloud) account. Vespin works only with GitHub."
---

Codex cloud is OpenAI's own way to run Codex in the cloud, started from ChatGPT and included with paid ChatGPT plans. Vespin runs Codex and Anthropic's Claude Code side by side, in a cloud sandbox for each agent or on your own machines, in one workspace your team shares. If Codex is the only agent you use and you pay for ChatGPT, Codex cloud costs nothing extra. Vespin is for when you want Claude Code beside it, an API key in the cloud, agents on your own machines, or a team inbox.

We build Vespin, so we have a stake in this. We checked every OpenAI fact below on its own pages on November 30, 2026, and we link each one.

## At a glance

| | Codex cloud | Vespin |
| --- | --- | --- |
| Where agents run | [OpenAI's cloud](https://learn.chatgpt.com/docs/cloud), a workspace per task | A [Vercel Sandbox](https://vercel.com/docs/vercel-sandbox) per agent, your Mac, or a Linux machine you add |
| Agents | Codex | Codex, Claude Code |
| Model billing | Your ChatGPT plan, with [credits or usage-based billing](https://learn.chatgpt.com/docs/pricing) to extend it | Your ChatGPT or Claude plan, or an OpenAI or Anthropic API key |
| Plans | [Plus ($20 a month), Pro, Business, Enterprise/Edu](https://learn.chatgpt.com/docs/pricing). Not an API key | Any ChatGPT plan Codex signs in with, or an API key |
| Price of the tool | Included in the plan | Free app. Cloud sandbox time past $10 a month per workspace is billed |
| Start a task from | [ChatGPT on the web, desktop, and phone, and the CLI](https://learn.chatgpt.com/docs/cloud) | Mac app, web app, Slack, automations |
| Git host | [GitHub or GitLab](https://learn.chatgpt.com/docs/cloud) | GitHub |
| Code review on GitHub | [Automatic code review](https://learn.chatgpt.com/docs/pricing) on Plus and up | Agents hear about failed checks and review comments on their own pull requests |
| Source | Hosted service. The [Codex CLI](https://github.com/openai/codex) is open source | Open source, Apache-2.0 |

## One agent or two

Codex cloud runs Codex only. Vespin runs Codex and Claude Code, each on the plan or key you connect, so a Codex agent and a Claude Code agent can work on the same task, or one can review the other's pull request. If you never use Claude Code, this difference doesn't matter to you.

## Paying for it

Codex cloud needs a paid ChatGPT plan, and OpenAI's [pricing page](https://learn.chatgpt.com/docs/pricing) lists no cloud features for Free, Go, or an API key. Cloud tasks come out of the same allowance as Codex on your laptop.

Vespin runs Codex on your ChatGPT plan, Business plans included, or on an OpenAI API key. You can add several plans and keys, and a turn starts on the first one with room. The app is free, and so are agents on your own machines. Cloud agents run in sandboxes, and each workspace gets $10 of sandbox time a month before it's billed.

## Where the work runs

Codex cloud gives [each task its own workspace](https://learn.chatgpt.com/docs/cloud), set up from an environment with an install script, variables, secrets, and network settings, and keeps working while your computer is asleep. You review the diff in ChatGPT and open a pull request from there.

Vespin gives each cloud agent its own sandbox with a checkout of your repository, set up from your workspace's cloud environment. A sandbox stops after 5 idle minutes and picks up where it left off, and we delete it after 7 days unused. See [How Vespin isolates coding agents](how-vespin-isolates-coding-agents.md). An agent can also run on your Mac or a Linux server you add, and you can move one from the cloud to your Mac mid-task. See [Where Vespin agents run](where-vespin-agents-run.md).

## Running many at once and teams

In Codex cloud, you run tasks in parallel by starting several from a published environment, which you can share with your ChatGPT workspace.

In Vespin, a task holds its agents, sub-tasks, and pull requests. Agents can start other agents, and a Manager, a long-lived agent you hand work to, starts and follows agents for you. When an agent needs a decision or a review it posts a thread to your inbox, so you don't have to open each task to find the one waiting on you. Teammates see each other's agents, can message them, and can fork one to carry on with their own plan. A Slack bot starts agents from a mention, and automations start them on a schedule or a GitHub or Sentry event.

## When Codex cloud is the better choice

- You use only Codex and already pay for ChatGPT.
- Your repositories are on GitLab.
- You want to start and check tasks from ChatGPT on your phone.
- You want no extra account or bill.

## When Vespin is the better choice

- You want Codex and Claude Code on the same work.
- You want to run Codex in the cloud on an API key.
- Some agents need your own Mac or a Linux server.
- Your team wants one inbox, shared agents, and Slack and automation triggers across all of it.
